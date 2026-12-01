'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  adjustStock,
  setOpeningStock,
  type AdjustStockInput,
  type OpeningStockInput,
} from '@/modules/inventory/adjustments';
import type { ActionResult } from '@/types/domain';

/**
 * Inventory server actions (plan §10.2, M6, M7).
 *
 * The permission is resolved from the session — the client never states who is
 * acting (plan §13).
 */

export async function adjustStockAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof adjustStock>>>> {
  try {
    const context = await requireContext('STOCK_ADJUST');

    const result = await adjustStock(context, rawInput);

    revalidatePath('/inventory');
    revalidatePath('/products');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function setOpeningStockAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof setOpeningStock>>>> {
  try {
    const context = await requireContext('STOCK_OPENING');

    const result = await setOpeningStock(context, rawInput);

    revalidatePath('/inventory');
    revalidatePath('/products');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { AdjustStockInput, OpeningStockInput };
