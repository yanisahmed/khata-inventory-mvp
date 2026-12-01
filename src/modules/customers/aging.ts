import {
  bucketAgingRows,
  bucketForDueDate,
  type AgingBucket,
  type AgingRow,
} from '@/modules/common/aging';
import {
  listCustomerLedgerSnapshots,
  type CustomerLedgerSnapshot,
} from '@/db/repositories/customer-ledger.repository';
import type { AppContext } from '@/types/domain';

/**
 * Receivables aging (plan §11.3, M15).
 *
 * The receivable of a customer is the sum of the ledger — the cached balance is
 * only a cache. The aging view lists the open amounts with the day they fall
 * due, so the owner can see which customer is overdue and by how much.
 *
 * A credit sale with no due date falls back to the oldest unpaid debit, so a
 * receivable never disappears from the aging report.
 */

export interface ReceivableAgingRow extends AgingRow {
  customerId: string;
  customerName: string;
  outstandingP: number;
}

export interface ReceivableAging {
  rows: ReceivableAgingRow[];
  buckets: Record<AgingBucket, number>;
  totalP: number;
  overdueP: number;
}

/**
 * The aging of the amounts owed to the business by each customer.
 *
 * The open amount per customer is derived from the ledger; the cached
 * `balanceP` is compared against it so drift is visible.
 */
export async function getReceivablesAging(
  context: AppContext,
  asOf: Date = new Date(),
): Promise<ReceivableAging> {
  const snapshots = await listCustomerLedgerSnapshots(context);

  const rows: ReceivableAgingRow[] = [];

  for (const snapshot of snapshots) {
    const outstandingP = Math.max(0, snapshot.ledgerBalanceP);

    if (outstandingP === 0) continue;

    // The oldest unpaid debit carries the due date; without a due date the age
    // falls back to the oldest debit's date.
    const oldest = snapshot.openDebits[0];
    const dueDate = oldest?.dueDate ?? oldest?.occurredAt ?? null;
    const bucket = bucketForDueDate(dueDate);

    rows.push({
      entryId: oldest?.entryId ?? snapshot.customerId,
      partyId: snapshot.customerId,
      partyName: snapshot.name,
      customerId: snapshot.customerId,
      customerName: snapshot.name,
      amountP: outstandingP,
      outstandingP,
      dueDate,
      daysOverdue: bucket === 'CURRENT' ? 0 : daysSince(dueDate, asOf),
      bucket,
    });
  }

  const { buckets, totalP, overdueP } = bucketAgingRows(rows);

  return { rows, buckets, totalP, overdueP };
}

/**
 * Compare the cached receivable with the sum of the ledger entries.
 *
 * A non-zero drift means a write escaped the transaction (plan §11.3).
 */
export async function reconcileReceivables(
  context: AppContext,
): Promise<Array<{ customerId: string; name: string; driftP: number }>> {
  const snapshots = await listCustomerLedgerSnapshots(context);

  return snapshots
    .map((snapshot) => ({
      customerId: snapshot.customerId,
      name: snapshot.name,
      driftP: snapshot.balanceP - snapshot.ledgerBalanceP,
    }))
    .filter((entry) => entry.driftP !== 0);
}

/** The snapshot of one customer, or null when it is not in the business. */
export async function getCustomerLedgerSnapshot(
  context: AppContext,
  customerId: string,
): Promise<CustomerLedgerSnapshot | null> {
  const snapshots = await listCustomerLedgerSnapshots(context);

  return (
    snapshots.find((snapshot) => snapshot.customerId === customerId) ?? null
  );
}

/** Whole days between a date and the reference date. */
function daysSince(date: Date | null, reference: Date): number {
  if (!date) return 0;

  const dayMs = 86_400_000;
  const from = new Date(date).setHours(0, 0, 0, 0);
  const to = new Date(reference).setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((to - from) / dayMs));
}
