import { describe, expect, it } from 'vitest';
import {
  formatQuantity,
  isZeroQuantity,
  normalizeQuantity,
  parseQuantityInput,
  quantityEquals,
  round3,
  sumQuantities,
} from '@/modules/common/quantity';

describe('round3', () => {
  it('rounds to 3 decimal places', () => {
    expect(round3(1.2345)).toBe(1.235);
    expect(round3(1.2344)).toBe(1.234);
    expect(round3(2)).toBe(2);
  });

  it('rounds negative halves away from zero', () => {
    expect(round3(-0.0005)).toBe(-0.001);
  });

  it('rejects non-finite input', () => {
    expect(() => round3(Number.NaN)).toThrow(/non-finite/);
  });
});

describe('normalizeQuantity', () => {
  it('collapses -0 to 0', () => {
    expect(Object.is(normalizeQuantity(-0), 0)).toBe(true);
  });

  it('strips floating point residue', () => {
    expect(normalizeQuantity(0.1 + 0.2)).toBe(0.3);
  });
});

describe('parseQuantityInput', () => {
  it('accepts whole and fractional text', () => {
    expect(parseQuantityInput('2')).toBe(2);
    expect(parseQuantityInput('1.5')).toBe(1.5);
    expect(parseQuantityInput('2.250')).toBe(2.25);
  });

  it('rejects more than three decimals and junk', () => {
    expect(() => parseQuantityInput('1.2345')).toThrow(/invalid quantity/);
    expect(() => parseQuantityInput('abc')).toThrow(/invalid quantity/);
    expect(() => parseQuantityInput('')).toThrow(/empty value/);
  });
});

describe('sumQuantities', () => {
  it('sums and normalises', () => {
    expect(sumQuantities([1.1, 2.2])).toBe(3.3);
    expect(sumQuantities([])).toBe(0);
  });
});

describe('quantityEquals', () => {
  it('compares within storage precision', () => {
    expect(quantityEquals(1.5, 1.5000001)).toBe(true);
    expect(quantityEquals(1.5, 1.6)).toBe(false);
  });
});

describe('isZeroQuantity', () => {
  it('treats residue as zero', () => {
    expect(isZeroQuantity(0)).toBe(true);
    expect(isZeroQuantity(-0.0001)).toBe(true);
    expect(isZeroQuantity(0.001)).toBe(false);
  });
});

describe('formatQuantity', () => {
  it('trims trailing zeros', () => {
    expect(formatQuantity(2, 'en')).toBe('2');
    expect(formatQuantity(2.5, 'en')).toBe('2.5');
  });
});
