import { describe, expect, it } from 'vitest';
import {
  applyBps,
  clampPoisha,
  distributeProportionally,
  formatPoisha,
  formatPoishaDelta,
  formatPoishaPlain,
  MAX_POISHA,
  parseMoneyInput,
  POISHA_PER_TAKA,
  poishaToTaka,
  roundHalfUp,
  sumPoisha,
  takaToPoisha,
} from '@/modules/common/money';

describe('roundHalfUp', () => {
  it('rounds positive halves away from zero', () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(1.5)).toBe(2);
    expect(roundHalfUp(2.5)).toBe(3);
  });

  it('rounds negative halves away from zero (symmetric)', () => {
    // Math.round(-0.5) is -0, which would silently drop a negative half.
    expect(roundHalfUp(-0.5)).toBe(-1);
    expect(roundHalfUp(-1.5)).toBe(-2);
    expect(roundHalfUp(-2.5)).toBe(-3);
  });

  it('rejects non-finite input', () => {
    expect(() => roundHalfUp(Number.NaN)).toThrow(/non-finite/);
    expect(() => roundHalfUp(Number.POSITIVE_INFINITY)).toThrow(/non-finite/);
  });
});

describe('takaToPoisha', () => {
  it('converts whole and fractional taka', () => {
    expect(takaToPoisha(1)).toBe(100);
    expect(takaToPoisha(0)).toBe(0);
    expect(takaToPoisha(1250.5)).toBe(125_050);
  });

  it('rejects more than two decimal places', () => {
    expect(() => takaToPoisha(10.005)).toThrow(/2 decimal places/);
    expect(() => takaToPoisha(0.001)).toThrow(/2 decimal places/);
  });

  it('accepts exactly two decimal places', () => {
    expect(takaToPoisha(10.01)).toBe(1001);
  });
});

describe('poishaToTaka', () => {
  it('round-trips through takaToPoisha', () => {
    for (const taka of [0, 1, 99.99, 1250.5, 500_000]) {
      expect(poishaToTaka(takaToPoisha(taka))).toBeCloseTo(taka, 2);
    }
  });

  it('rejects non-integer poisha', () => {
    expect(() => poishaToTaka(10.5)).toThrow(/integer poisha/);
  });
});

describe('applyBps', () => {
  it('applies a basis-point rate with half-up rounding', () => {
    expect(applyBps(10_000, 500)).toBe(500); // 5% of 100.00 taka
    expect(applyBps(1000, 500)).toBe(50);
    expect(applyBps(0, 500)).toBe(0);
  });

  it('rounds half away from zero', () => {
    // 5% of 10 poisha = 0.5 poisha -> 1
    expect(applyBps(10, 500)).toBe(1);
    expect(applyBps(-10, 500)).toBe(-1);
  });

  it('supports zero and high rates', () => {
    expect(applyBps(1000, 0)).toBe(0);
    expect(applyBps(1000, 10_000)).toBe(1000);
  });
});

describe('parseMoneyInput', () => {
  it('accepts plain, grouped and symbol-prefixed text', () => {
    expect(parseMoneyInput('1250')).toBe(125_000);
    expect(parseMoneyInput('1,250.50')).toBe(125_050);
    expect(parseMoneyInput('৳1,250.50')).toBe(125_050);
    expect(parseMoneyInput('  99  ')).toBe(9_900);
  });

  it('rejects malformed and over-precise input', () => {
    expect(() => parseMoneyInput('12.345')).toThrow(/invalid amount/);
    expect(() => parseMoneyInput('abc')).toThrow(/invalid amount/);
    expect(() => parseMoneyInput('')).toThrow(/empty value/);
    expect(() => parseMoneyInput('1.2.3')).toThrow(/invalid amount/);
  });
});

describe('formatPoishaPlain', () => {
  it('formats poisha without grouping', () => {
    expect(formatPoishaPlain(125_050)).toBe('1250.50');
    expect(formatPoishaPlain(125_000)).toBe('1250');
    expect(formatPoishaPlain(0)).toBe('0');
  });

  it('formats negatives', () => {
    expect(formatPoishaPlain(-50)).toBe('-0.50');
  });
});

describe('formatPoisha', () => {
  it('includes the taka symbol and two decimals', () => {
    const formatted = formatPoisha(125_050, 'en');
    expect(formatted).toContain('1,250.50');
  });

  it('produces a Bengali variant', () => {
    const formatted = formatPoisha(125_050, 'bn');
    expect(formatted).toContain('৳');
  });

  it('can omit the symbol', () => {
    expect(formatPoisha(125_050, 'en', { withSymbol: false })).toContain('1,250.50');
  });
});

describe('formatPoishaDelta', () => {
  it('prefixes a sign', () => {
    expect(formatPoishaDelta(100, 'en').startsWith('+')).toBe(true);
    expect(formatPoishaDelta(-100, 'en').startsWith('−')).toBe(true);
    expect(formatPoishaDelta(0, 'en').startsWith('+')).toBe(false);
  });
});

describe('sumPoisha and clampPoisha', () => {
  it('sums amounts', () => {
    expect(sumPoisha([100, 250, -50])).toBe(300);
    expect(sumPoisha([])).toBe(0);
  });

  it('clamps into range', () => {
    expect(clampPoisha(500, 0, 100)).toBe(100);
    expect(clampPoisha(-5, 0, 100)).toBe(0);
    expect(clampPoisha(50, 0, 100)).toBe(50);
  });

  it('rejects amounts beyond the safe maximum', () => {
    expect(() => clampPoisha(MAX_POISHA + 1, 0, MAX_POISHA)).toThrow(/maximum/);
  });
});

describe('distributeProportionally', () => {
  it('never loses or invents poisha', () => {
    const parts = distributeProportionally(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('allocates in proportion', () => {
    expect(distributeProportionally(1000, [3, 1])).toEqual([750, 250]);
  });

  it('handles a zero weight sum by putting everything on the first line', () => {
    const parts = distributeProportionally(100, [0, 0]);
    expect(parts).toEqual([100, 0]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('returns an empty array for no weights', () => {
    expect(distributeProportionally(100, [])).toEqual([]);
  });

  it('keeps the remainder on the first line for odd splits', () => {
    const parts = distributeProportionally(10, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10);
  });
});

describe('POISHA_PER_TAKA', () => {
  it('is 100', () => {
    expect(POISHA_PER_TAKA).toBe(100);
  });
});
