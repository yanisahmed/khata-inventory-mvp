'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createExpense,
  voidExpense,
  type CreateExpenseInput,
  type VoidExpenseInput,
} from '@/modules/expenses/service';
import type { ActionResult } from '@/types/domain';

/**
 * Expense actions (plan §10.2).
 *
 * Creating an expense needs `EXPENSE_CREATE`; voiding one needs the stronger
 * `EXPENSE_VOID` permission, because a void puts the money back (plan §13).
 */

export async function createExpenseAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createExpense>>>> {
  try {
    const context = await requireContext('EXPENSE_CREATE');

    const result = await createExpense(context, rawInput);

    revalidatePath('/expenses');
    revalidatePath('/payments');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function voidExpenseAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof voidExpense>>>> {
  try {
    const context = await requireContext('EXPENSE_VOID');

    const result = await voidExpense(context, rawInput);

    revalidatePath('/expenses');
    revalidatePath('/payments');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { CreateExpenseInput, VoidExpenseInput };
