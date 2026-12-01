import { describe, expect, it } from 'vitest';
import {
  balanceValueP,
  cogsForLine,
  movementValueP,
  recalculateWac,
} from '@/modules/inventory/costing';

describe('recalculateWac', () => {
  it('computes the average cost after a stock in', () => {
    // 10 units at 100.00 + 10 units at 200.00 -> average 150.00
    const wac = recalculateWac(
      { quantity: 10, wacP: 10_000 },
      10,
      20_000,
    );
    expect(wac).toBe(15_000);
  });

  it('leaves the cost unchanged when nothing comes in', () => {
    expect(recalculateWac({ quantity: 10, wacP: 10_000 }, 0, 20_000)).toBe(
      10_000,
    );
  });

  it('uses the incoming cost for the first stock', () => {
    expect(recalculateWac({ quantity: 0, wacP: 0 }, 5, 7_500)).toBe(7_500);
  });

  it('rounds half up', () => {
    // (1 × 0 + 1 × 5) / 2 = 2.5 -> 3
    expect(recalculateWac({ quantity: 1, wacP: 0 }, 1, 5)).toBe(3);
  });

  it('keeps the cost unchanged when the incoming quantity is negative', () => {
    expect(recalculateWac({ quantity: 10, wacP: 10_000 }, -5, 20_000)).toBe(
      10_000,
    );
  });
});

describe('movementValueP', () => {
  it('values a movement at the current average cost', () => {
    expect(movementValueP(3, 1_000)).toBe(3_000);
    expect(movementValueP(2.5, 1_000)).toBe(2_500);
  });

  it('returns a negative value for a stock out', () => {
    expect(movementValueP(-3, 1_000)).toBe(-3_000);
  });
});

describe('cogsForLine', () => {
  it('computes cost of goods sold from the snapshot', () => {
    expect(cogsForLine(3, 7_500)).toBe(22_500);
    expect(cogsForLine(1, 0)).toBe(0);
  });
});

describe('balanceValueP', () => {
  it('values the on-hand stock', () => {
    expect(balanceValueP({ quantity: 10, wacP: 12_345 })).toBe(123_450);
  });
});
