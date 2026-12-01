'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createSaleReturn,
  voidSale,
  type SaleReturnInput,
  type VoidSaleInput,
} from '@/modules/sales/returns';
import type { ActionResult } from '@/types/domain';

/**
 * Sale void and return actions (plan §10.2).
 *
 * Both require a permission the server resolves from the session — the
 * client never states who is acting (plan §13, US-17).
 */

export async function voidSaleAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof voidSale>>>> {
  try {
    const context = await requireContext('SALE_VOID');

    const result = await voidSale(context, rawInput);

    revalidatePath('/dashboard');
    revalidatePath('/sales');
    revalidatePath('/inventory');
    revalidatePath('/customers');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createSaleReturnAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createSaleReturn>>>> {
  try {
    const context = await requireContext('SALE_RETURN');

    const result = await createSaleReturn(context, rawInput);

    revalidatePath('/dashboard');
    revalidatePath('/sales');
    revalidatePath('/inventory');
    revalidatePath('/customers');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { SaleReturnInput, VoidSaleInput };
