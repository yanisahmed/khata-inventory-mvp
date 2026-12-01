'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createBranch,
  updateBusinessSettings,
  type CreateBranchInput,
  type UpdateBusinessSettingsInput,
} from '@/modules/settings/service';
import {
  createCashAccount,
  type CreateCashAccountInput,
} from '@/modules/payments/service';
import type { ActionResult } from '@/types/domain';

/**
 * Settings server actions (plan §10.2).
 *
 * The permission is resolved from the session — the client never states who is
 * acting (plan §13).
 */

export async function updateBusinessSettingsAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof updateBusinessSettings>>>> {
  try {
    const context = await requireContext('BUSINESS_SETTINGS');

    const result = await updateBusinessSettings(context, rawInput);

    revalidatePath('/settings');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createBranchAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createBranch>>>> {
  try {
    const context = await requireContext('BRANCH_MANAGE');

    const result = await createBranch(context, rawInput);

    revalidatePath('/settings');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createCashAccountAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createCashAccount>>>> {
  try {
    const context = await requireContext('CASH_ACCOUNT_MANAGE');

    const result = await createCashAccount(context, rawInput);

    revalidatePath('/settings');
    revalidatePath('/payments');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { CreateBranchInput, CreateCashAccountInput, UpdateBusinessSettingsInput };
