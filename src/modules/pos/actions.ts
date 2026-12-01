'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import { createSale, type CreateSaleInput } from '@/modules/sales/service';
import { newIdempotencyKey } from '@/modules/common/ids';
import type { ActionResult } from '@/types/domain';

/**
 * POS server actions (plan §10.2).
 *
 * The idempotency key is generated SERVER-side per request so a retried
 * request with the same key is recognised as a replay. The client sends the
 * key it received with the cart, which is what makes a double-submit safe.
 */

export async function createSaleAction(
  rawInput: unknown,
  idempotencyKey?: string,
): Promise<ActionResult<Awaited<ReturnType<typeof createSale>>>> {
  try {
    const context = await requireContext('SALE_CREATE');
    const key = idempotencyKey ?? newIdempotencyKey();

    const sale = await createSale(context, rawInput, key);

    revalidatePath('/dashboard');
    revalidatePath('/sales');
    revalidatePath('/inventory');

    return ok(sale);
  } catch (error) {
    return toErrorResult(error);
  }
}

/**
 * The sale input type, for the client.
 *
 * Only async functions may be exported from a `'use server'` module, so the
 * schema is re-exported as a type only.
 */
export type { CreateSaleInput };
