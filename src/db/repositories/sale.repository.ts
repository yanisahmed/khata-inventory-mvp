import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { SaleModel, type SaleDoc } from '../models/sale.model';
import { PaymentModel, type PaymentDoc } from '../models/payment.model';
import { CashAccountModel } from '../models/cash-account.model';
import { BusinessModel } from '../models/business.model';
import { CounterModel } from '../models/counter.model';
import { AppError } from '@/modules/common/errors';
import { ScopedRepository, type RepoOptions } from './base.repository';
import type { AppContext, PaymentMethod, MfsProvider } from '@/types/domain';

/**
 * Sale, payment and counter repository (plan §12).
 *
 * These functions own the writes for the checkout transaction so the sales
 * module never touches a Mongoose model directly.
 */

export interface SaleListFilter {
  branchId?: string;
  customerId?: string;
  cashierId?: string;
  status?: 'COMPLETED' | 'PARTIALLY_PAID' | 'VOIDED';
  paymentMode?: 'CASH' | 'CREDIT' | 'SPLIT';
  from?: Date;
  to?: Date;
  search?: string;
}

export class SaleRepository extends ScopedRepository<SaleDoc> {
  constructor() {
    super(SaleModel as never);
  }

  async list(
    context: AppContext,
    filter: SaleListFilter = {},
    options: RepoOptions = {},
  ): Promise<SaleDoc[]> {
    const query: QueryFilter<SaleDoc> = {
      ...this.softDeleteFilter(context, options),
    };

    if (filter.branchId) {
      query.branchId = new Types.ObjectId(filter.branchId);
    }
    if (filter.customerId) {
      query.customerId = new Types.ObjectId(filter.customerId);
    }
    if (filter.cashierId) {
      query.cashierId = new Types.ObjectId(filter.cashierId);
    }
    if (filter.status) {
      query.status = filter.status;
    }
    if (filter.paymentMode) {
      query.paymentMode = filter.paymentMode;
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
        { invoiceNumber: pattern },
        { customerNameSnapshot: pattern },
      ];
    }

    return SaleModel.find(query)
      .session(options.session ?? null)
      .sort({ createdAt: -1 })
      .limit(200)
      .lean()
      .exec() as unknown as Promise<SaleDoc[]>;
  }

  /** The payments recorded against a sale. */
  async paymentsFor(
    context: AppContext,
    saleId: string,
    options: RepoOptions = {},
  ): Promise<PaymentDoc[]> {
    return PaymentModel.find({
      businessId: new Types.ObjectId(context.businessId),
      referenceType: 'SALE',
      referenceId: new Types.ObjectId(saleId),
      deletedAt: null,
    })
      .session(options.session ?? null)
      .sort({ createdAt: 1 })
      .lean()
      .exec() as unknown as Promise<PaymentDoc[]>;
  }
}

export const saleRepository = new SaleRepository();


export interface SaleInsertInput {
  branchId: string;
  invoiceNumber: string;
  status: 'COMPLETED' | 'PARTIALLY_PAID' | 'VOIDED';
  paymentMode: 'CASH' | 'CREDIT' | 'SPLIT';
  customerId: string | null;
  customerNameSnapshot?: string;
  cashierId: string;
  items: Array<{
    productId: string;
    name: string;
    sku?: string;
    barcode?: string;
    quantity: number;
    unit: string;
    unitPriceP: number;
    discountP: number;
    taxRateBps: number;
    taxP: number;
    lineTotalP: number;
    unitCostP: number;
    cogsP: number;
  }>;
  totals: {
    subtotalP: number;
    discountP: number;
    taxP: number;
    totalP: number;
  };
  paidP: number;
  dueP: number;
  dueDate?: Date | null;
  taxInclusive: boolean;
  costTotalP: number;
  idempotencyKey: string;
  note?: string;
  receiptNo?: string;
}

export interface PaymentInsertInput {
  branchId: string;
  direction: 'IN' | 'OUT';
  method: PaymentMethod;
  provider?: MfsProvider;
  amountP: number;
  cashAccountId: string;
  entityType: 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE' | 'OTHER';
  entityId?: string;
  referenceType?: 'SALE' | 'PURCHASE' | 'MANUAL';
  referenceId?: string;
  referenceNo?: string;
  occurredAt?: Date;
  note?: string;
}

/** Insert a sale. */
export async function insertSale(
  context: AppContext,
  input: SaleInsertInput,
  session: ClientSession,
): Promise<SaleDoc> {
  const [sale] = await SaleModel.create(
    [
      {
        branchId: new Types.ObjectId(input.branchId),
        invoiceNumber: input.invoiceNumber,
        status: input.status,
        paymentMode: input.paymentMode,
        customerId: input.customerId
          ? new Types.ObjectId(input.customerId)
          : null,
        customerNameSnapshot: input.customerNameSnapshot,
        cashierId: new Types.ObjectId(input.cashierId),
        items: input.items.map((item) => ({
          productId: new Types.ObjectId(item.productId),
          name: item.name,
          sku: item.sku,
          barcode: item.barcode,
          quantity: item.quantity,
          unit: item.unit,
          unitPriceP: item.unitPriceP,
          discountP: item.discountP,
          taxRateBps: item.taxRateBps,
          taxP: item.taxP,
          lineTotalP: item.lineTotalP,
          unitCostP: item.unitCostP,
          cogsP: item.cogsP,
          returnedQuantity: 0,
        })),
        totals: input.totals,
        paidP: input.paidP,
        dueP: input.dueP,
        dueDate: input.dueDate ?? null,
        taxInclusive: input.taxInclusive,
        costTotalP: input.costTotalP,
        idempotencyKey: input.idempotencyKey,
        note: input.note,
        voidedAt: null,
        receiptNo: input.receiptNo,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return sale;
}

/** Find a sale by its idempotency key — the replay check (plan §14.2). */
export async function findSaleByIdempotencyKey(
  context: AppContext,
  idempotencyKey: string,
): Promise<SaleDoc | null> {
  return SaleModel.findOne({
    businessId: new Types.ObjectId(context.businessId),
    idempotencyKey,
  })
    .lean()
    .exec();
}

/** Insert a payment row. */
export async function insertPayment(
  context: AppContext,
  input: PaymentInsertInput,
  session: ClientSession,
): Promise<PaymentDoc> {
  const [payment] = await PaymentModel.create(
    [
      {
        branchId: new Types.ObjectId(input.branchId),
        direction: input.direction,
        method: input.method,
        provider: input.provider,
        amountP: input.amountP,
        cashAccountId: new Types.ObjectId(input.cashAccountId),
        entityType: input.entityType,
        entityId: input.entityId
          ? new Types.ObjectId(input.entityId)
          : undefined,
        referenceType: input.referenceType,
        referenceId: input.referenceId
          ? new Types.ObjectId(input.referenceId)
          : undefined,
        referenceNo: input.referenceNo,
        occurredAt: input.occurredAt ?? new Date(),
        note: input.note,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return payment;
}

/** Move money into (or out of) a cash account. */
export async function adjustCashAccount(
  context: AppContext,
  cashAccountId: string,
  deltaP: number,
  session: ClientSession,
): Promise<void> {
  await CashAccountModel.updateOne(
    {
      _id: new Types.ObjectId(cashAccountId),
      businessId: new Types.ObjectId(context.businessId),
    },
    { $inc: { balanceP: deltaP } },
    { session },
  );
}

/** The business settings that affect a checkout. */
export async function getBusinessSettings(
  context: AppContext,
  session: ClientSession,
): Promise<{
  taxRateBps: number;
  taxInclusive: boolean;
  creditLimitEnabled: boolean;
  name: string;
} | null> {
  const business = await BusinessModel.findById(context.businessId)
    .session(session)
    .lean()
    .exec();

  if (!business) return null;

  return {
    taxRateBps: business.taxRateBps,
    taxInclusive: business.taxInclusive,
    creditLimitEnabled: business.creditLimitEnabled,
    name: business.name,
  };
}

/**
 * Allocate the next invoice number for the business.
 *
 * A counter document is incremented atomically inside the transaction, so the
 * sequence is gapless and unique (plan §14.3).
 */
export async function nextInvoiceNumber(
  context: AppContext,
  session: ClientSession,
): Promise<string> {
  const key = `sale:${context.businessId}`;
  const counter = await CounterModel.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { session, upsert: true, returnDocument: 'after' },
  );

  const seq = counter?.seq ?? 1;
  return `INV-${String(seq).padStart(6, '0')}`;
}

/** The customer for a credit sale, with the cached balance. */
export async function getCustomerForSale(
  context: AppContext,
  customerId: string,
  session: ClientSession,
): Promise<{
  _id: Types.ObjectId;
  name: string;
  balanceP: number;
  creditLimitP: number | null;
} | null> {
  const { CustomerModel } = await import('../models/customer.model');
  const customer = await CustomerModel.findOne({
    _id: new Types.ObjectId(customerId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session)
    .lean()
    .exec();

  if (!customer) return null;

  return {
    _id: customer._id,
    name: customer.name,
    balanceP: customer.balanceP,
    creditLimitP: customer.creditLimitP,
  };
}

/** The active products referenced by the cart lines. */
export async function getProductsForSale(
  context: AppContext,
  productIds: string[],
  session: ClientSession,
): Promise<
  Array<{
    _id: Types.ObjectId;
    name: string;
    sku?: string;
    barcode?: string;
    unit: string;
    taxRateBps?: number;
  }>
> {
  const { ProductModel } = await import('../models/product.model');
  return ProductModel.find({
    _id: {
      $in: productIds.map((id) => new Types.ObjectId(id)),
    },
    businessId: new Types.ObjectId(context.businessId),
    status: 'ACTIVE',
    deletedAt: null,
  })
    .session(session)
    .lean()
    .exec();
}

/** The active cash accounts referenced by the payments. */
export async function getCashAccountsForSale(
  context: AppContext,
  accountIds: string[],
  session: ClientSession,
): Promise<Array<{ _id: Types.ObjectId; name: string }>> {
  return CashAccountModel.find({
    _id: { $in: accountIds.map((id) => new Types.ObjectId(id)) },
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
    isActive: true,
  })
    .session(session)
    .select('_id name')
    .lean()
    .exec();
}

/** A sale document, attached to the current transaction. */
export async function findSaleForUpdate(
  context: AppContext,
  saleId: string,
  session: ClientSession,
): Promise<SaleDoc | null> {
  return SaleModel.findOne({
    _id: new Types.ObjectId(saleId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session)
    .exec();
}

/** The payments recorded against a sale, attached to the transaction. */
export async function listPaymentsForSale(
  context: AppContext,
  saleId: string,
  session: ClientSession,
): Promise<PaymentDoc[]> {
  return PaymentModel.find({
    businessId: new Types.ObjectId(context.businessId),
    referenceType: 'SALE',
    referenceId: new Types.ObjectId(saleId),
    deletedAt: null,
  })
    .session(session)
    .exec();
}

/**
 * Persist the fields the void and return flows change.
 *
 * Only these fields are written — the original sale rows are retained and
 * never rewritten wholesale (plan R10).
 */
export async function updateSaleState(
  context: AppContext,
  saleId: string,
  update: {
    status?: 'COMPLETED' | 'PARTIALLY_PAID' | 'VOIDED';
    voidedAt?: Date | null;
    voidReason?: string;
    returnedQuantities?: Array<{ productId: string; returnedQuantity: number }>;
  },
  session: ClientSession,
): Promise<void> {
  const fields: Record<string, unknown> = {};

  if (update.status !== undefined) fields.status = update.status;
  if (update.voidedAt !== undefined) fields.voidedAt = update.voidedAt;
  if (update.voidReason !== undefined) fields.voidReason = update.voidReason;

  if (update.returnedQuantities) {
    for (const entry of update.returnedQuantities) {
      await SaleModel.updateOne(
        {
          _id: new Types.ObjectId(saleId),
          'items.productId': new Types.ObjectId(entry.productId),
        },
        { $set: { 'items.$.returnedQuantity': entry.returnedQuantity } },
        { session },
      );
    }
  }

  if (Object.keys(fields).length === 0) return;

  await SaleModel.updateOne(
    { _id: new Types.ObjectId(saleId) },
    { $set: fields },
    { session },
  );
}

/** Throw when a required record is missing. */
export function assertFound<T>(
  value: T | null | undefined,
  message: string,
): asserts value is T {
  if (!value) {
    throw AppError.notFound(message);
  }
}
