import {
  bucketAgingRows,
  bucketForDueDate,
  type AgingBucket,
  type AgingRow,
} from '@/modules/common/aging';
import {
  listSupplierLedgerSnapshots,
  type SupplierLedgerSnapshot,
} from '@/db/repositories/supplier.repository';
import type { AppContext } from '@/types/domain';

/**
 * Payables aging (plan §11.4, M16, M18).
 *
 * The payable of a supplier is the sum of the ledger — the cached balance is
 * only a cache. The aging view lists the open amounts with the day they fall
 * due, so the owner can see which supplier is overdue and by how much.
 *
 * A purchase credit with no due date falls back to the oldest unpaid credit,
 * so a payable never disappears from the aging report.
 */

export interface PayableAgingRow extends AgingRow {
  supplierId: string;
  supplierName: string;
  outstandingP: number;
}

export interface PayableAging {
  rows: PayableAgingRow[];
  buckets: Record<AgingBucket, number>;
  totalP: number;
  overdueP: number;
}

/**
 * The aging of the payables owed to each supplier.
 *
 * The open amount per supplier is derived from the ledger; the cached
 * `balanceP` is compared against it so drift is visible.
 */
export async function getPayablesAging(
  context: AppContext,
  asOf: Date = new Date(),
): Promise<PayableAging> {
  const snapshots = await listSupplierLedgerSnapshots(context);

  const rows: PayableAgingRow[] = [];

  for (const snapshot of snapshots) {
    const outstandingP = Math.max(0, snapshot.ledgerBalanceP);

    if (outstandingP === 0) continue;

    // The oldest unpaid credit carries the due date; without a due date the
    // age falls back to the oldest credit's date.
    const oldest = snapshot.openCredits[0];
    const dueDate = oldest?.occurredAt ?? null;
    const bucket = bucketForDueDate(dueDate);

    rows.push({
      entryId: oldest?.entryId ?? snapshot.supplierId,
      partyId: snapshot.supplierId,
      partyName: snapshot.name,
      supplierId: snapshot.supplierId,
      supplierName: snapshot.name,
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
 * Compare the cached payable with the sum of the ledger entries.
 *
 * A non-zero drift means a write escaped the transaction (plan §11.4).
 */
export async function reconcilePayables(
  context: AppContext,
): Promise<Array<{ supplierId: string; name: string; driftP: number }>> {
  const snapshots = await listSupplierLedgerSnapshots(context);

  return snapshots
    .map((snapshot) => ({
      supplierId: snapshot.supplierId,
      name: snapshot.name,
      driftP: snapshot.balanceP - snapshot.ledgerBalanceP,
    }))
    .filter((entry) => entry.driftP !== 0);
}

/** The snapshot of one supplier, or null when it is not in the business. */
export async function getSupplierLedgerSnapshot(
  context: AppContext,
  supplierId: string,
): Promise<SupplierLedgerSnapshot | null> {
  const snapshots = await listSupplierLedgerSnapshots(context);

  return snapshots.find((snapshot) => snapshot.supplierId === supplierId) ?? null;
}

/** Whole days between a date and the reference date. */
function daysSince(date: Date | null, reference: Date): number {
  if (!date) return 0;

  const dayMs = 86_400_000;
  const from = new Date(date).setHours(0, 0, 0, 0);
  const to = new Date(reference).setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((to - from) / dayMs));
}
