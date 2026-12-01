import { roundHalfUp } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';

/**
 * Weighted average cost (plan §11.2).
 *
 * WAC is tracked per product per branch. Money values are integer poisha;
 * quantities are 3-dp numbers.
 */
export interface WacState {
  quantity: number;
  wacP: number;
}

/**
 * Recompute the weighted average cost after a stock IN.
 *
 * newWac = (oldQty × oldWac + inQty × inUnitCost) / (oldQty + inQty)
 *
 * A stock OUT does not change the average cost.
 */
export function recalculateWac(
  state: WacState,
  inQuantity: number,
  inUnitCostP: number,
): number {
  const oldQuantity = normalizeQuantity(state.quantity);
  const incoming = normalizeQuantity(inQuantity);

  if (incoming <= 0) {
    return Math.round(state.wacP);
  }

  const totalQuantity = normalizeQuantity(oldQuantity + incoming);
  if (totalQuantity <= 0) {
    return Math.round(state.wacP);
  }

  const totalValue =
    oldQuantity * state.wacP + incoming * inUnitCostP;

  return roundHalfUp(totalValue / totalQuantity);
}

/**
 * The value of a stock movement at the current weighted average cost.
 *
 * Used to value adjustments and purchase returns, where the average cost
 * itself does not change.
 */
export function movementValueP(
  quantity: number,
  wacP: number,
): number {
  return roundHalfUp(normalizeQuantity(quantity) * wacP);
}

/**
 * The COGS for a sale line, from the WAC snapshot.
 *
 * The snapshot is taken when the sale happens so a later price change never
 * rewrites historical profit (plan §11.2).
 */
export function cogsForLine(
  quantity: number,
  unitCostP: number,
): number {
  return roundHalfUp(normalizeQuantity(quantity) * unitCostP);
}

/**
 * Inventory valuation for one balance row.
 */
export function balanceValueP(state: WacState): number {
  return movementValueP(state.quantity, state.wacP);
}
