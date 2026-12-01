'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createSupplier,
  type CreateSupplierInput,
} from '@/modules/suppliers/service';
import type { ActionResult } from '@/types/domain';

/**
 * Supplier server actions (plan §10.2).
 *
 * The permission is resolved from the session — the client never states who
 * is acting (plan §13).
 */

export async function createSupplierAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createSupplier>>>> {
  try {
    const context = await requireContext('SUPPLIER_WRITE');

    const result = await createSupplier(context, rawInput);

    revalidatePath('/suppliers');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { CreateSupplierInput };
