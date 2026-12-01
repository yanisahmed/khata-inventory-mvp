import { describe, expect, it } from 'vitest';
import {
  AGING_BUCKETS,
  bucketAgingRows,
  bucketForDaysOverdue,
  bucketForDueDate,
  daysOverdue,
  type AgingRow,
} from '@/modules/common/aging';
import { addDays, toBusinessDay } from '@/modules/common/dates';

/**
 * Aging buckets (plan §11.3, §11.4, M15).
 */

describe('bucketForDaysOverdue', () => {
  it('places an amount that is not yet due in CURRENT', () => {
    expect(bucketForDaysOverdue(0)).toBe('CURRENT');
    expect(bucketForDaysOverdue(-5)).toBe('CURRENT');
  });

  it('places 1–30 days in DUE_1_30', () => {
    expect(bucketForDaysOverdue(1)).toBe('DUE_1_30');
    expect(bucketForDaysOverdue(30)).toBe('DUE_1_30');
  });

  it('places 31–60 days in DUE_31_60', () => {
    expect(bucketForDaysOverdue(31)).toBe('DUE_31_60');
    expect(bucketForDaysOverdue(60)).toBe('DUE_31_60');
  });

  it('places 61–90 days in DUE_61_90', () => {
    expect(bucketForDaysOverdue(61)).toBe('DUE_61_90');
    expect(bucketForDaysOverdue(90)).toBe('DUE_61_90');
  });

  it('places anything beyond 90 days in DUE_90_PLUS', () => {
    expect(bucketForDaysOverdue(91)).toBe('DUE_90_PLUS');
    expect(bucketForDaysOverdue(400)).toBe('DUE_90_PLUS');
  });
});

describe('daysOverdue', () => {
  it('returns 0 for a due date in the future', () => {
    const future = addDays(toBusinessDay(new Date()), 10);
    expect(daysOverdue(new Date(`${future}T00:00:00.000+06:00`))).toBe(0);
  });

  it('counts the days since a past due date', () => {
    const past = addDays(toBusinessDay(new Date()), -15);
    expect(daysOverdue(new Date(`${past}T00:00:00.000+06:00`))).toBe(15);
  });

  it('returns 0 for a missing due date', () => {
    expect(daysOverdue(null)).toBe(0);
    expect(daysOverdue(undefined)).toBe(0);
  });
});

describe('bucketForDueDate', () => {
  it('buckets a past due date by how late it is', () => {
    const past = addDays(toBusinessDay(new Date()), -45);
    expect(
      bucketForDueDate(new Date(`${past}T00:00:00.000+06:00`)),
    ).toBe('DUE_31_60');
  });

  it('treats a missing due date as current', () => {
    expect(bucketForDueDate(null)).toBe('CURRENT');
  });
});

describe('bucketAgingRows', () => {
  const row = (
    entryId: string,
    amountP: number,
    bucket: AgingRow['bucket'],
  ): AgingRow => ({
    entryId,
    partyId: 'party',
    partyName: 'Party',
    amountP,
    dueDate: null,
    daysOverdue: 0,
    bucket,
  });

  it('sums the buckets to the total outstanding', () => {
    const result = bucketAgingRows([
      row('a', 1_000, 'CURRENT'),
      row('b', 2_000, 'DUE_1_30'),
      row('c', 3_000, 'DUE_31_60'),
      row('d', 4_000, 'DUE_61_90'),
      row('e', 5_000, 'DUE_90_PLUS'),
    ]);

    expect(result.totalP).toBe(15_000);
    expect(result.overdueP).toBe(14_000);

    const bucketSum = AGING_BUCKETS.reduce(
      (sum, bucket) => sum + result.buckets[bucket],
      0,
    );
    expect(bucketSum).toBe(result.totalP);
  });

  it('returns zeroed buckets for no rows', () => {
    const result = bucketAgingRows([]);

    expect(result.totalP).toBe(0);
    expect(result.overdueP).toBe(0);
    for (const bucket of AGING_BUCKETS) {
      expect(result.buckets[bucket]).toBe(0);
    }
  });
});
