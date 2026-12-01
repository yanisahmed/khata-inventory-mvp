import { describe, expect, it } from 'vitest';
import { computeDueAmount, computeSaleTotals } from '@/modules/sales/totals';

describe('computeSaleTotals', () => {
  it('computes a simple cash line with no tax or discount', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 2,
          unitPriceP: 10_000, // 100.00 taka
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 6_000,
        },
      ],
      0,
    );

    expect(result.totals.subtotalP).toBe(20_000);
    expect(result.totals.taxP).toBe(0);
    expect(result.totals.totalP).toBe(20_000);
    expect(result.costTotalP).toBe(12_000);
  });

  it('applies a line discount before tax', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 10_000,
          discountP: 2_000, // 20.00 off
          taxRateBps: 500, // 5%
          unitCostP: 0,
        },
      ],
      0,
    );

    // Net 80.00, tax 4.00, total 84.00
    expect(result.lines[0].taxP).toBe(400);
    expect(result.lines[0].lineTotalP).toBe(8_400);
    expect(result.totals.totalP).toBe(8_400);
  });

  it('applies a bill discount after line discounts', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 10_000,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 0,
        },
        {
          productId: 'p2',
          quantity: 1,
          unitPriceP: 10_000,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 0,
        },
      ],
      4_000,
    );

    expect(result.totals.subtotalP).toBe(20_000);
    expect(result.totals.totalP).toBe(16_000);
    // The bill discount is spread across the two lines.
    expect(result.lines[0].lineTotalP).toBe(8_000);
    expect(result.lines[1].lineTotalP).toBe(8_000);
  });

  it('keeps the receipt adding up when a bill discount is uneven', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 3_333,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 0,
        },
        {
          productId: 'p2',
          quantity: 1,
          unitPriceP: 6_667,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 0,
        },
      ],
      1_000,
    );

    const sumOfLines = result.lines.reduce((sum, line) => sum + line.lineTotalP, 0);
    expect(sumOfLines).toBe(result.totals.totalP);
  });

  it('never lets the bill discount exceed the subtotal', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 1_000,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 0,
        },
      ],
      999_999,
    );

    expect(result.totals.totalP).toBe(0);
    expect(result.totals.discountP).toBe(1_000);
  });

  it('never lets a line discount exceed the line value', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 1_000,
          discountP: 5_000,
          taxRateBps: 0,
          unitCostP: 0,
        },
      ],
      0,
    );

    expect(result.lines[0].discountP).toBe(1_000);
    expect(result.totals.totalP).toBe(0);
  });

  it('computes COGS from the cost snapshot', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 3,
          unitPriceP: 12_000,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 7_500,
        },
      ],
      0,
    );

    expect(result.costTotalP).toBe(22_500);
  });

  it('handles fractional quantities', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 2.5,
          unitPriceP: 4_000,
          discountP: 0,
          taxRateBps: 0,
          unitCostP: 2_000,
        },
      ],
      0,
    );

    expect(result.totals.subtotalP).toBe(10_000);
    expect(result.costTotalP).toBe(5_000);
  });

  it('sums tax across lines', () => {
    const result = computeSaleTotals(
      [
        {
          productId: 'p1',
          quantity: 1,
          unitPriceP: 10_000,
          discountP: 0,
          taxRateBps: 500,
          unitCostP: 0,
        },
        {
          productId: 'p2',
          quantity: 1,
          unitPriceP: 20_000,
          discountP: 0,
          taxRateBps: 500,
          unitCostP: 0,
        },
      ],
      0,
    );

    expect(result.totals.taxP).toBe(500 + 1_000);
    expect(result.totals.totalP).toBe(10_500 + 21_000);
  });
});

describe('computeDueAmount', () => {
  it('returns the unpaid remainder', () => {
    expect(computeDueAmount(10_000, 4_000)).toBe(6_000);
  });

  it('never goes negative on an overpayment', () => {
    expect(computeDueAmount(10_000, 12_000)).toBe(0);
  });

  it('is zero for a fully paid sale', () => {
    expect(computeDueAmount(10_000, 10_000)).toBe(0);
  });
});
