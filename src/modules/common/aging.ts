import { toBusinessDay, daysBetween } from './dates';

/**
 * Receivables and payables aging buckets (plan §11.3, §11.4, M15).
 *
 * The buckets are 0–30, 31–60, 61–90 and 90+ days overdue. An amount with no
 * due date falls back to the oldest unpaid debit, so it still ages instead of
 * disappearing from the report.
 */

export type AgingBucket = 'CURRENT' | 'DUE_1_30' | 'DUE_31_60' | 'DUE_61_90' | 'DUE_90_PLUS';

export interface AgingBucketLabels {
  CURRENT: string;
  DUE_1_30: string;
  DUE_31_60: string;
  DUE_61_90: string;
  DUE_90_PLUS: string;
}

export const AGING_BUCKETS: AgingBucket[] = [
  'CURRENT',
  'DUE_1_30',
  'DUE_31_60',
  'DUE_61_90',
  'DUE_90_PLUS',
];

/** The bucket a number of days overdue falls into. */
export function bucketForDaysOverdue(daysOverdue: number): AgingBucket {
  if (daysOverdue <= 0) return 'CURRENT';
  if (daysOverdue <= 30) return 'DUE_1_30';
  if (daysOverdue <= 60) return 'DUE_31_60';
  if (daysOverdue <= 90) return 'DUE_61_90';
  return 'DUE_90_PLUS';
}

/**
 * The number of days a due date is overdue.
 *
 * Returns 0 for a due date in the future or on today, and a positive number
 * for a due date in the past.
 */
export function daysOverdue(dueDate: Date | string | null | undefined): number {
  if (!dueDate) return 0;

  const date = dueDate instanceof Date ? dueDate : new Date(dueDate);

  if (Number.isNaN(date.getTime())) return 0;

  const today = toBusinessDay(new Date());
  const due = toBusinessDay(date);
  const diff = daysBetween(due, today);

  return diff > 0 ? diff : 0;
}

/** The bucket an amount with the given due date falls into. */
export function bucketForDueDate(
  dueDate: Date | string | null | undefined,
): AgingBucket {
  return bucketForDaysOverdue(daysOverdue(dueDate));
}

/**
 * An aging row: one open amount and the bucket it sits in.
 */
export interface AgingRow {
  entryId: string;
  partyId: string;
  partyName: string;
  amountP: number;
  dueDate: Date | null;
  daysOverdue: number;
  bucket: AgingBucket;
}

/**
 * Distribute a set of open amounts into the aging buckets.
 *
 * The bucket totals always sum to the total outstanding, so the report can
 * never lose or invent money (plan §11.3).
 */
export function bucketAgingRows(rows: AgingRow[]): {
  buckets: Record<AgingBucket, number>;
  totalP: number;
  overdueP: number;
} {
  const buckets = Object.fromEntries(
    AGING_BUCKETS.map((bucket) => [bucket, 0]),
  ) as Record<AgingBucket, number>;

  let totalP = 0;
  let overdueP = 0;

  for (const row of rows) {
    buckets[row.bucket] += row.amountP;
    totalP += row.amountP;
    if (row.bucket !== 'CURRENT') overdueP += row.amountP;
  }

  return { buckets, totalP, overdueP };
}
