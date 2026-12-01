'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createCashAccount,
  recordCashMovement,
  reconcileCashDay,
  type CreateCashAccountInput,
  type RecordCashMovementInput,
  type ReconcileCashDayInput,
} from '@/modules/payments/service';
import type { ActionResult } from '@/types/domain';

/**
 * Cashbook and reconciliation actions (plan §10.2).
 *
 * The permission is resolved from the session — the client never states who
 * is acting or which business it belongs to (plan §13).
 */

export async function createCashAccountAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createCashAccount>>>> {
  try {
    const context = await requireContext('CASH_ACCOUNT_MANAGE');

    const result = await createCashAccount(context, rawInput);

    revalidatePath('/payments');
    revalidatePath('/settings/accounts');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordCashMovementAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof recordCashMovement>>>> {
  try {
    const context = await requireContext('CASH_ACCOUNT_MANAGE');

    const result = await recordCashMovement(context, rawInput);

    revalidatePath('/payments');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function reconcileCashDayAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof reconcileCashDay>>>> {
  try {
    const context = await requireContext('CASH_RECONCILE');

    const result = await reconcileCashDay(context, rawInput);

    revalidatePath('/payments/reconcile');
    revalidatePath('/payments');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type {
  CreateCashAccountInput,
  RecordCashMovementInput,
  ReconcileCashDayInput,
};
