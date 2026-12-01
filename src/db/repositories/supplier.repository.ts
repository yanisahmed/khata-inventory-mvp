import { Types, type ClientSession } from 'mongoose';
import {
  SupplierModel,
  type SupplierDoc,
} from '../models/supplier.model';
import {
  SupplierLedgerEntryModel,
  type SupplierLedgerEntryDoc,
  type SupplierLedgerType,
} from '../models/supplier-ledger-entry.model';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Supplier and supplier-ledger repository (plan §12).
 *
 * The supplier ledger is the authoritative record of what the business owes a
 * supplier. The cached `balanceP` on the supplier document is written in the
 * SAME transaction as the ledger entry and is never edited on its own
 * (plan §11.4).
 *
 * Direction convention (plan §11.4):
 *   CREDIT increases what the business owes the supplier (payable up).
 *   DEBIT   reduces what the business owes the supplier (payment or return).
 */

export interface SupplierListFilter {
  status?: 'ACTIVE' | 'BLOCKED';
  search?: string;
}

export interface SupplierLedgerChange {
  supplierId: string;
  branchId?: string;
  type: SupplierLedgerType;
  /** CREDIT increases the payable; DEBIT reduces it. */
  direction: 'DEBIT' | 'CREDIT';
  /** Positive magnitude in poisha. */
  amountP: number;
  referenceType?: 'PURCHASE' | 'PAYMENT' | 'RETURN' | 'MANUAL';
  referenceId?: string;
  note?: string;
  occurredAt?: Date;
}

export interface SupplierLedgerResult {
  entryId: string;
  balanceAfterP: number;
}

/** The suppliers of a business. */
export async function listSuppliers(
  context: AppContext,
  filter: SupplierListFilter = {},
  limit = 200,
): Promise<SupplierDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.status) {
    query.status = filter.status;
  }

  if (filter.search) {
    const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(escaped, 'i');
    query.$or = [{ name: pattern }, { phone: pattern }];
  }

  return SupplierModel.find(query)
    .sort({ name: 1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<SupplierDoc[]>;
}

/** A single supplier, scoped to the business. */
export async function findSupplier(
  context: AppContext,
  supplierId: string,
  session?: ClientSession,
): Promise<SupplierDoc | null> {
  return SupplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session ?? null)
    .lean()
    .exec() as unknown as Promise<SupplierDoc | null>;
}

/** Create a supplier. */
export async function insertSupplier(
  context: AppContext,
  input: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    notes?: string;
    openingBalanceP: number;
  },
  session: ClientSession,
): Promise<SupplierDoc> {
  const [supplier] = await SupplierModel.create(
    [
      {
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        notes: input.notes,
        openingBalanceP: input.openingBalanceP,
        // The balance starts at zero — the OPENING ledger entry establishes it.
        // Pre-setting it here would count the opening balance twice.
        balanceP: 0,
        status: 'ACTIVE',
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return supplier;
}

/**
 * Append a supplier ledger entry and update the cached payable balance.
 *
 * Both writes share the caller's transaction, so a rollback undoes them
 * together and the balance can never drift from the ledger.
 */
export async function appendSupplierLedgerEntry(
  context: AppContext,
  change: SupplierLedgerChange,
  session: ClientSession,
): Promise<SupplierLedgerResult> {
  if (change.amountP <= 0) {
    throw AppError.validation('The ledger amount must be greater than zero.');
  }

  const supplierId = new Types.ObjectId(change.supplierId);

  const supplier = await SupplierModel.findOne({
    _id: supplierId,
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session)
    .exec();

  if (!supplier) {
    throw AppError.notFound('Supplier not found.');
  }

  const effect =
    change.direction === 'CREDIT' ? change.amountP : -change.amountP;
  const balanceAfterP = supplier.balanceP + effect;

  const [entry] = await SupplierLedgerEntryModel.create(
    [
      {
        branchId: change.branchId
          ? new Types.ObjectId(change.branchId)
          : undefined,
        supplierId,
        type: change.type,
        direction: change.direction,
        amountP: change.amountP,
        balanceAfterP,
        referenceType: change.referenceType,
        referenceId: change.referenceId
          ? new Types.ObjectId(change.referenceId)
          : undefined,
        note: change.note,
        occurredAt: change.occurredAt ?? new Date(),
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  await SupplierModel.updateOne(
    { _id: supplierId },
    { $set: { balanceP: balanceAfterP } },
    { session },
  );

  return { entryId: String(entry._id), balanceAfterP };
}

/** The ledger entries for a supplier, oldest first. */
export async function listSupplierEntries(
  context: AppContext,
  supplierId: string,
  options: { from?: Date; to?: Date; limit?: number } = {},
  session?: ClientSession,
): Promise<SupplierLedgerEntryDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    supplierId: new Types.ObjectId(supplierId),
    deletedAt: null,
  };

  if (options.from || options.to) {
    query.occurredAt = {
      ...(options.from ? { $gte: options.from } : {}),
      ...(options.to ? { $lte: options.to } : {}),
    };
  }

  return SupplierLedgerEntryModel.find(query)
    .session(session ?? null)
    .sort({ occurredAt: 1 })
    .limit(options.limit ?? 500)
    .lean()
    .exec() as unknown as Promise<SupplierLedgerEntryDoc[]>;
}

/**
 * Recompute a supplier's balance from the ledger and compare it with the
 * cached value. A non-zero drift means a write escaped the transaction
 * (plan §11.4).
 */
export async function reconcileSupplierBalance(
  context: AppContext,
  supplierId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  const supplier = await SupplierModel.findOne({
    _id: new Types.ObjectId(supplierId),
    businessId: new Types.ObjectId(context.businessId),
  })
    .lean()
    .exec();

  if (!supplier) {
    throw AppError.notFound('Supplier not found.');
  }

  const entries = await SupplierLedgerEntryModel.find({
    businessId: new Types.ObjectId(context.businessId),
    supplierId: new Types.ObjectId(supplierId),
    deletedAt: null,
  })
    .select('direction amountP')
    .lean()
    .exec();

  // The OPENING entry is in the ledger, so the entry sum already includes the
  // opening balance — adding `openingBalanceP` again would double-count it.
  const computedP = entries.reduce(
    (sum, entry) =>
      sum + (entry.direction === 'CREDIT' ? entry.amountP : -entry.amountP),
    0,
  );

  return {
    cachedP: supplier.balanceP,
    computedP,
    driftP: supplier.balanceP - computedP,
  };
}

export interface SupplierLedgerSnapshot {
  supplierId: string;
  name: string;
  /** The cached payable balance. */
  balanceP: number;
  openingBalanceP: number;
  /** The open credits and when they were raised, oldest first. */
  openCredits: Array<{
    entryId: string;
    amountP: number;
    occurredAt: Date;
  }>;
  /** The running balance derived from the ledger. */
  ledgerBalanceP: number;
}

/**
 * The ledger snapshot of every supplier in the business.
 *
 * The payable view is derived from the ledger — the cached balance on the
 * supplier document is only compared against it (plan §11.4).
 */
export async function listSupplierLedgerSnapshots(
  context: AppContext,
): Promise<SupplierLedgerSnapshot[]> {
  const suppliers = await SupplierModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .select('_id name balanceP openingBalanceP')
    .lean()
    .exec();

  if (suppliers.length === 0) return [];

  const entries = await SupplierLedgerEntryModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .sort({ occurredAt: 1 })
    .lean()
    .exec();

  const supplierIds = new Set(
    suppliers.map((supplier) => String(supplier._id)),
  );

  const openCredits = new Map<
    string,
    Array<{ entryId: string; amountP: number; occurredAt: Date }>
  >();
  const running = new Map<string, number>();

  for (const entry of entries) {
    const supplierId = String(entry.supplierId);

    if (!supplierIds.has(supplierId)) continue;

    const effect =
      entry.direction === 'CREDIT' ? entry.amountP : -entry.amountP;
    running.set(supplierId, (running.get(supplierId) ?? 0) + effect);

    if (entry.direction !== 'CREDIT') continue;

    const open = openCredits.get(supplierId) ?? [];
    open.push({
      entryId: String(entry._id),
      amountP: entry.amountP,
      occurredAt: entry.occurredAt,
    });
    openCredits.set(supplierId, open);
  }

  return suppliers.map((supplier) => {
    const supplierId = String(supplier._id);
    return {
      supplierId,
      name: supplier.name,
      balanceP: supplier.balanceP,
      openingBalanceP: supplier.openingBalanceP,
      openCredits: openCredits.get(supplierId) ?? [],
      // The OPENING entry is itself in the ledger, so the running sum already
      // includes the opening balance — it must not be added a second time.
      ledgerBalanceP: running.get(supplierId) ?? 0,
    };
  });
}
