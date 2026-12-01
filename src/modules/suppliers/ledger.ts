import {
  appendSupplierLedgerEntry,
  listSupplierEntries,
  listSuppliers as listSupplierRecords,
  findSupplier as findSupplierRecord,
  reconcileSupplierBalance as reconcileBalance,
  type SupplierLedgerChange,
  type SupplierLedgerResult,
  type SupplierListFilter,
} from '@/db/repositories/supplier.repository';
import type { AppContext } from '@/types/domain';

/**
 * Supplier khata ledger (plan §8.5, §8.6, §11.4).
 *
 * The ledger is the authoritative record of what the business owes a supplier.
 * The cached `balanceP` on the supplier document is written in the SAME
 * transaction as the ledger entry and is never edited on its own.
 *
 * The primitives live in `src/db/repositories/supplier.repository.ts`; this
 * module is the domain-facing API over them.
 */

export type { SupplierLedgerChange, SupplierLedgerResult, SupplierListFilter };

/** Append a ledger entry and update the cached supplier balance. */
export async function appendSupplierLedger(
  context: AppContext,
  change: SupplierLedgerChange,
  session: Parameters<typeof appendSupplierLedgerEntry>[2],
): Promise<SupplierLedgerResult> {
  return appendSupplierLedgerEntry(context, change, session);
}

/** The ledger entries for a supplier, oldest first. */
export async function listLedgerEntries(
  context: AppContext,
  supplierId: string,
  options?: { from?: Date; to?: Date; limit?: number },
): ReturnType<typeof listSupplierEntries> {
  return listSupplierEntries(context, supplierId, options);
}

/** The suppliers of the business. */
export async function listSuppliers(
  context: AppContext,
  filter: SupplierListFilter = {},
): ReturnType<typeof listSupplierRecords> {
  return listSupplierRecords(context, filter);
}

/** A single supplier. */
export async function getSupplier(
  context: AppContext,
  supplierId: string,
): ReturnType<typeof findSupplierRecord> {
  return findSupplierRecord(context, supplierId);
}

/**
 * Compare the cached supplier balance with the sum of the ledger entries.
 * A non-zero drift means a write escaped the transaction (plan §11.4).
 */
export async function reconcileSupplierBalance(
  context: AppContext,
  supplierId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  return reconcileBalance(context, supplierId);
}
