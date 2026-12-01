import { applyBps, distributeProportionally, roundHalfUp } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { MoneyBreakdown } from '@/types/domain';

/**
 * Sale totals (plan §11.1, US-01).
 *
 * Documented order of operations:
 *   1. Line gross = unitPrice × quantity
 *   2. Line net   = line gross − line discount
 *   3. Line tax   = roundHalfUp(line net × taxRateBps / 10000)
 *   4. Subtotal   = Σ line net
 *   5. Bill discount is spread across lines proportionally to line net
 *   6. Total      = Σ (line net − allocated discount) + Σ tax
 *
 * The tax charged is the sum of per-line taxes already rounded, so the printed
 * receipt always adds up to the printed total.
 */

export interface SaleLineInput {
  productId: string;
  quantity: number;
  /** Unit price in poisha. */
  unitPriceP: number;
  /** Line-level discount in poisha, across the whole line. */
  discountP: number;
  /** Tax rate in basis points for this line. */
  taxRateBps: number;
  /** Cost per unit in poisha (WAC snapshot). */
  unitCostP: number;
}

export interface SaleLineTotals {
  productId: string;
  quantity: number;
  unitPriceP: number;
  discountP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
  unitCostP: number;
  cogsP: number;
}

export interface SaleTotalsResult {
  lines: SaleLineTotals[];
  totals: MoneyBreakdown;
  /** Total cost of goods sold for the sale. */
  costTotalP: number;
}

/**
 * Compute the totals for a set of sale lines.
 *
 * @param billDiscountP Bill-level discount in poisha.
 */
export function computeSaleTotals(
  lines: SaleLineInput[],
  billDiscountP: number,
): SaleTotalsResult {
  const computed: SaleLineTotals[] = lines.map((line) => {
    const quantity = normalizeQuantity(line.quantity);
    const grossP = roundHalfUp(line.unitPriceP * quantity);
    const discountP = Math.min(line.discountP, grossP);
    const netP = grossP - discountP;
    const taxP = applyBps(netP, line.taxRateBps);

    return {
      productId: line.productId,
      quantity,
      unitPriceP: line.unitPriceP,
      discountP,
      taxRateBps: line.taxRateBps,
      taxP,
      lineTotalP: netP + taxP,
      unitCostP: line.unitCostP,
      cogsP: roundHalfUp(quantity * line.unitCostP),
    };
  });

  const subtotalP = computed.reduce((sum, line) => sum + line.lineTotalP - line.taxP, 0);
  const taxTotalP = computed.reduce((sum, line) => sum + line.taxP, 0);
  const costTotalP = computed.reduce((sum, line) => sum + line.cogsP, 0);

  // Spread the bill discount across lines in proportion to their net value,
  // so the per-line totals still add up exactly.
  const netValues = computed.map(
    (line) => line.lineTotalP - line.taxP,
  );
  const cappedBillDiscount = Math.min(
    Math.max(0, billDiscountP),
    subtotalP,
  );
  const discountParts = distributeProportionally(
    cappedBillDiscount,
    netValues,
  );

  const adjustedLines = computed.map((line, index) => {
    const allocatedDiscount = discountParts[index] ?? 0;
    const netAfterDiscount = line.lineTotalP - line.taxP - allocatedDiscount;
    return {
      ...line,
      lineTotalP: netAfterDiscount + line.taxP,
    };
  });

  const totalP = adjustedLines.reduce((sum, line) => sum + line.lineTotalP, 0);

  return {
    lines: adjustedLines,
    totals: {
      subtotalP,
      discountP: cappedBillDiscount + computed.reduce((sum, line) => sum + line.discountP, 0),
      taxP: taxTotalP,
      totalP,
    },
    costTotalP,
  };
}

/**
 * The amount left due after the payments made at the counter.
 *
 * `dueP` is what becomes a receivable on the customer khata (plan §8.3).
 */
export function computeDueAmount(
  totalP: number,
  paidP: number,
): number {
  return Math.max(0, totalP - paidP);
}
