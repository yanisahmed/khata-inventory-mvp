import {
  appendCustomerLedgerEntry,
  listCustomerEntries,
  reconcileCustomerBalance as reconcileBalance,
  type CustomerLedgerChange,
  type CustomerLedgerResult,
} from '@/db/repositories/customer-ledger.repository';
import type { AppContext } from '@/types/domain';

/**
 * Customer khata ledger (plan §8.4, §11.3).
 *
 * The ledger is the authoritative record of customer balances. The cached
 * `balanceP` on the customer document is written in the SAME transaction as
 * the ledger entry, and never edited on its own.
 *
 * The primitives live in `src/db/repositories/customer-ledger.repository.ts`;
 * this module is the domain-facing API over them.
 */

export type { CustomerLedgerChange, CustomerLedgerResult };

/** Append a ledger entry and update the cached customer balance. */
export async function appendCustomerLedger(
  context: AppContext,
  change: CustomerLedgerChange,
  session: Parameters<typeof appendCustomerLedgerEntry>[2],
): Promise<CustomerLedgerResult> {
  return appendCustomerLedgerEntry(context, change, session);
}

/** The ledger entries for a customer, oldest first. */
export async function listLedgerEntries(
  context: AppContext,
  customerId: string,
  options?: { from?: Date; to?: Date; limit?: number },
): ReturnType<typeof listCustomerEntries> {
  return listCustomerEntries(context, customerId, options);
}

/**
 * Compare the cached customer balance with the sum of the ledger entries.
 * A non-zero drift means a write escaped the transaction (plan §11.3).
 */
export async function reconcileCustomerBalance(
  context: AppContext,
  customerId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  return reconcileBalance(context, customerId);
}
