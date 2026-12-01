import { Types, type ClientSession } from 'mongoose';
import { CustomerLedgerEntryModel, type CustomerLedgerEntryDoc } from '../models/customer-ledger-entry.model';
import { CustomerModel } from '../models/customer.model';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';
import type { CustomerLedgerType } from '../models/customer-ledger-entry.model';

/**
 * Customer ledger repository (plan §12).
 *
 * The ledger is the authoritative record of a customer's balance. The cached
 * `balanceP` on the customer document is written in the SAME transaction as
 * the ledger entry and is never edited on its own (plan §11.3).
 */

export interface CustomerLedgerChange {
  customerId: string;
  branchId?: string;
  type: CustomerLedgerType;
  /** DEBIT increases what the customer owes; CREDIT reduces it. */
  direction: 'DEBIT' | 'CREDIT';
  /** Positive magnitude in poisha. */
  amountP: number;
  referenceType?: 'SALE' | 'PAYMENT' | 'RETURN' | 'MANUAL';
  referenceId?: string;
  dueDate?: Date | null;
  note?: string;
  occurredAt?: Date;
}

export interface CustomerLedgerResult {
  entryId: string;
  balanceAfterP: number;
}

/**
 * Append a ledger entry and update the cached customer balance.
 *
 * Both writes share the caller's transaction, so a rollback undoes them
 * together.
 */
export async function appendCustomerLedgerEntry(
  context: AppContext,
  change: CustomerLedgerChange,
  session: ClientSession,
): Promise<CustomerLedgerResult> {
  if (change.amountP <= 0) {
    throw AppError.validation('The ledger amount must be greater than zero.');
  }

  const customerId = new Types.ObjectId(change.customerId);

  const customer = await CustomerModel.findOne({
    _id: customerId,
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session)
    .exec();

  if (!customer) {
    throw AppError.notFound('Customer not found.');
  }

  const effect =
    change.direction === 'DEBIT' ? change.amountP : -change.amountP;
  const balanceAfterP = customer.balanceP + effect;

  const [entry] = await CustomerLedgerEntryModel.create(
    [
      {
        branchId: change.branchId
          ? new Types.ObjectId(change.branchId)
          : undefined,
        customerId,
        type: change.type,
        direction: change.direction,
        amountP: change.amountP,
        balanceAfterP,
        referenceType: change.referenceType,
        referenceId: change.referenceId
          ? new Types.ObjectId(change.referenceId)
          : undefined,
        dueDate: change.dueDate ?? null,
        note: change.note,
        occurredAt: change.occurredAt ?? new Date(),
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  await CustomerModel.updateOne(
    { _id: customerId },
    { $set: { balanceP: balanceAfterP } },
    { session },
  );

  return { entryId: String(entry._id), balanceAfterP };
}

/** The ledger entries for a customer, oldest first. */
export async function listCustomerEntries(
  context: AppContext,
  customerId: string,
  options: { from?: Date; to?: Date; limit?: number } = {},
  session?: ClientSession,
): Promise<CustomerLedgerEntryDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    customerId: new Types.ObjectId(customerId),
    deletedAt: null,
  };

  if (options.from || options.to) {
    query.occurredAt = {
      ...(options.from ? { $gte: options.from } : {}),
      ...(options.to ? { $lte: options.to } : {}),
    };
  }

  return CustomerLedgerEntryModel.find(query)
    .session(session ?? null)
    .sort({ occurredAt: 1 })
    .limit(options.limit ?? 500)
    .lean()
    .exec() as unknown as Promise<CustomerLedgerEntryDoc[]>;
}

/**
 * Recompute a customer's balance from the ledger and compare it with the
 * cached value. Used by the reconciliation check (plan §11.3).
 */
export async function reconcileCustomerBalance(
  context: AppContext,
  customerId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  const customer = await CustomerModel.findOne({
    _id: new Types.ObjectId(customerId),
    businessId: new Types.ObjectId(context.businessId),
  })
    .lean()
    .exec();

  if (!customer) {
    throw AppError.notFound('Customer not found.');
  }

  const entries = await CustomerLedgerEntryModel.find({
    businessId: new Types.ObjectId(context.businessId),
    customerId: new Types.ObjectId(customerId),
    deletedAt: null,
  })
    .select('direction amountP')
    .lean()
    .exec();

  // The OPENING entry is in the ledger, so the entry sum already includes the
  // opening balance — adding `openingBalanceP` again would double-count it.
  const computedP = entries.reduce(
    (sum, entry) =>
      sum + (entry.direction === 'DEBIT' ? entry.amountP : -entry.amountP),
    0,
  );

  return {
    cachedP: customer.balanceP,
    computedP,
    driftP: customer.balanceP - computedP,
  };
}

export interface CustomerLedgerSnapshot {
  customerId: string;
  name: string;
  /** The cached receivable balance. */
  balanceP: number;
  openingBalanceP: number;
  /** The open debits and when they were raised, oldest first. */
  openDebits: Array<{
    entryId: string;
    amountP: number;
    occurredAt: Date;
    dueDate: Date | null;
  }>;
  /** The running balance derived from the ledger. */
  ledgerBalanceP: number;
}

/**
 * The ledger snapshot of every customer in the business.
 *
 * The receivable view is derived from the ledger — the cached balance on the
 * customer document is only compared against it (plan §11.3).
 */
export async function listCustomerLedgerSnapshots(
  context: AppContext,
): Promise<CustomerLedgerSnapshot[]> {
  const customers = await CustomerModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .select('_id name balanceP openingBalanceP')
    .lean()
    .exec();
  if (customers.length === 0) return [];
  const entries = await CustomerLedgerEntryModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .sort({ occurredAt: 1 })
    .lean()
    .exec();
  const customerIds = new Set(
    customers.map((customer) => String(customer._id)),
  );
  const openDebits = new Map<
    string,
    Array<{
      entryId: string;
      amountP: number;
      occurredAt: Date;
      dueDate: Date | null;
    }>
  >();
  const running = new Map<string, number>();
  for (const entry of entries) {
    const customerId = String(entry.customerId);
    if (!customerIds.has(customerId)) continue;
    const effect =
      entry.direction === 'DEBIT' ? entry.amountP : -entry.amountP;
    running.set(customerId, (running.get(customerId) ?? 0) + effect);
    if (entry.direction !== 'DEBIT') continue;
    const open = openDebits.get(customerId) ?? [];
    open.push({
      entryId: String(entry._id),
      amountP: entry.amountP,
      occurredAt: entry.occurredAt,
      dueDate: entry.dueDate ?? null,
    });
    openDebits.set(customerId, open);
  }
  return customers.map((customer) => {
    const customerId = String(customer._id);
    return {
      customerId,
      name: customer.name,
      balanceP: customer.balanceP,
      openingBalanceP: customer.openingBalanceP,
      openDebits: openDebits.get(customerId) ?? [],
      // The OPENING entry is itself in the ledger, so the running sum already
      // includes the opening balance — it must not be added a second time.
      ledgerBalanceP: running.get(customerId) ?? 0,
    };
  });
}
