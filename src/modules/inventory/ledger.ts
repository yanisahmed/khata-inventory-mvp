import type { ClientSession } from 'mongoose';
import {
  applyStockDelta,
  readBalance,
  type StockDeltaInput,
  type StockDeltaResult,
} from '@/db/repositories/inventory.repository';
import type { AppContext } from '@/types/domain';

/**
 * Stock ledger (plan §8.8, §11.7, §14.3).
 *
 * The ledger is the ONLY way stock changes. `InventoryBalance.quantity` is a
 * cache of the sum of StockMovement deltas, and both are written in the same
 * transaction — there is no code path that changes a quantity without
 * recording a movement.
 *
 * The atomic primitives live in `src/db/repositories/inventory.repository.ts`;
 * this module is the domain-facing API over them.
 */

export type StockChange = StockDeltaInput;

export type StockChangeResult = StockDeltaResult;

/**
 * Apply a stock change and record the corresponding movement.
 *
 * For a negative delta the update is conditional on having enough stock
 * (`quantity >= required`), so two concurrent sales can never oversell the
 * same SKU (plan §14.3, US-15).
 */
export async function applyStockChange(
  context: AppContext,
  change: StockChange,
  session: ClientSession,
): Promise<StockChangeResult> {
  return applyStockDelta(context, change, session);
}

/** Read the on-hand quantity for a product at a branch. */
export async function getBalance(
  context: AppContext,
  branchId: string,
  productId: string,
  session?: ClientSession,
): Promise<{ quantity: number; wacP: number } | null> {
  return readBalance(context, branchId, productId, session);
}

/**
 * The weighted average cost per unit for a product at a branch.
 *
 * Used as the cost snapshot when a sale line is created.
 */
export async function getUnitCostP(
  context: AppContext,
  branchId: string,
  productId: string,
  session?: ClientSession,
): Promise<number> {
  const balance = await getBalance(context, branchId, productId, session);
  return balance?.wacP ?? 0;
}
