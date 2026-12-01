import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import {
  PurchaseModel,
  type PurchaseDoc,
  type PurchaseItemDoc,
} from '../models/purchase.model';
import { CounterModel } from '../models/counter.model';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Purchase order repository (plan §12).
 *
 * The repository owns the purchase writes so the purchases module never
 * touches a Mongoose model directly.
 */

export interface PurchaseListFilter {
  branchId?: string;
  supplierId?: string;
  status?: 'DRAFT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
  from?: Date;
  to?: Date;
  search?: string;
}

export interface PurchaseLineInput {
  productId: string;
  name: string;
  sku?: string;
  quantityOrdered: number;
  unitCostP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
}

/** The purchase orders of a business, newest first. */
export async function listPurchases(
  context: AppContext,
  filter: PurchaseListFilter = {},
  limit = 200,
): Promise<PurchaseDoc[]> {
  const query: QueryFilter<PurchaseDoc> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.branchId) {
    query.branchId = new Types.ObjectId(filter.branchId);
  }
  if (filter.supplierId) {
    query.supplierId = new Types.ObjectId(filter.supplierId);
  }
  if (filter.status) {
    query.status = filter.status;
  }
  if (filter.from || filter.to) {
    query.createdAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }
  if (filter.search) {
    const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(escaped, 'i');
    query.$or = [
      { purchaseOrderNumber: pattern },
      { supplierNameSnapshot: pattern },
      { supplierInvoiceNo: pattern },
    ];
  }

  return PurchaseModel.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<PurchaseDoc[]>;
}

/** A single purchase order, scoped to the business. */
export async function findPurchase(
  context: AppContext,
  purchaseId: string,
  session?: ClientSession,
): Promise<PurchaseDoc | null> {
  return PurchaseModel.findOne({
    _id: new Types.ObjectId(purchaseId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session ?? null)
    .lean()
    .exec() as unknown as Promise<PurchaseDoc | null>;
}

/** Insert a purchase order. */
export async function insertPurchase(
  context: AppContext,
  input: {
    branchId: string;
    purchaseOrderNumber: string;
    supplierId: string;
    supplierNameSnapshot: string;
    status: 'DRAFT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
    items: PurchaseLineInput[];
    totals: {
      subtotalP: number;
      discountP: number;
      taxP: number;
      totalP: number;
    };
    paidP: number;
    dueP: number;
    supplierInvoiceNo?: string;
    expectedAt?: Date | null;
    note?: string;
  },
  session: ClientSession,
): Promise<PurchaseDoc> {
  const [purchase] = await PurchaseModel.create(
    [
      {
        branchId: new Types.ObjectId(input.branchId),
        purchaseOrderNumber: input.purchaseOrderNumber,
        supplierId: new Types.ObjectId(input.supplierId),
        supplierNameSnapshot: input.supplierNameSnapshot,
        status: input.status,
        items: input.items.map((item) => ({
          productId: new Types.ObjectId(item.productId),
          name: item.name,
          sku: item.sku,
          quantityOrdered: item.quantityOrdered,
          quantityReceived: 0,
          unitCostP: item.unitCostP,
          taxRateBps: item.taxRateBps,
          taxP: item.taxP,
          lineTotalP: item.lineTotalP,
          quantityReturned: 0,
        })),
        totals: input.totals,
        paidP: input.paidP,
        dueP: input.dueP,
        supplierInvoiceNo: input.supplierInvoiceNo,
        expectedAt: input.expectedAt ?? null,
        receivedAt: null,
        note: input.note,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return purchase;
}

/**
 * Persist the fields the receipt flow changes.
 *
 * The received quantities are cumulative, so a second receipt of the same
 * product adds to the first rather than replacing it (plan §8.5).
 */
export async function updatePurchaseState(
  context: AppContext,
  purchaseId: string,
  update: {
    status?: 'DRAFT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
    items?: Array<{
      productId: string;
      quantityReceived: number;
      quantityReturned?: number;
    }>;
    totals?: {
      subtotalP: number;
      discountP: number;
      taxP: number;
      totalP: number;
    };
    paidP?: number;
    dueP?: number;
    receivedAt?: Date | null;
    supplierInvoiceNo?: string;
  },
  session: ClientSession,
): Promise<void> {
  const fields: Record<string, unknown> = {};

  if (update.status !== undefined) fields.status = update.status;
  if (update.totals !== undefined) fields.totals = update.totals;
  if (update.paidP !== undefined) fields.paidP = update.paidP;
  if (update.dueP !== undefined) fields.dueP = update.dueP;
  if (update.receivedAt !== undefined) fields.receivedAt = update.receivedAt;
  if (update.supplierInvoiceNo !== undefined) {
    fields.supplierInvoiceNo = update.supplierInvoiceNo;
  }

  if (update.items) {
    for (const entry of update.items) {
      const itemFields: Record<string, unknown> = {
        'items.$.quantityReceived': entry.quantityReceived,
      };

      if (entry.quantityReturned !== undefined) {
        itemFields['items.$.quantityReturned'] = entry.quantityReturned;
      }

      await PurchaseModel.updateOne(
        {
          _id: new Types.ObjectId(purchaseId),
          'items.productId': new Types.ObjectId(entry.productId),
        },
        { $set: itemFields },
        { session },
      );
    }
  }

  if (Object.keys(fields).length === 0) return;

  await PurchaseModel.updateOne(
    { _id: new Types.ObjectId(purchaseId) },
    { $set: fields },
    { session },
  );
}

/**
 * Allocate the next purchase order number for the business.
 *
 * A counter document is incremented atomically inside the transaction, so the
 * sequence is gapless and unique (plan §14.3).
 */
export async function nextPurchaseOrderNumber(
  context: AppContext,
  session: ClientSession,
): Promise<string> {
  const key = `purchase:${context.businessId}`;
  const counter = await CounterModel.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { session, upsert: true, returnDocument: 'after' },
  );

  const seq = counter?.seq ?? 1;
  return `PO-${String(seq).padStart(6, '0')}`;
}

/** The purchase items of a purchase, typed for the domain layer. */
export function purchaseItems(
  purchase: PurchaseDoc,
): PurchaseItemDoc[] {
  return purchase.items;
}

/** Throw when a required record is missing. */
export function assertPurchaseFound(
  value: PurchaseDoc | null | undefined,
  message = 'Purchase order not found.',
): asserts value is PurchaseDoc {
  if (!value) {
    throw AppError.notFound(message);
  }
}
