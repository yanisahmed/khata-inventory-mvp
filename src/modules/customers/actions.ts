'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createCustomer,
  recordCustomerPayment,
  updateCustomer,
  writeOffCustomerBalance,
  type CreateCustomerInput,
  type RecordCustomerPaymentInput,
  type UpdateCustomerInput,
  type WriteOffCustomerInput,
} from '@/modules/customers/service';
import type { ActionResult } from '@/types/domain';

/**
 * Customer server actions (plan §10.2).
 *
 * The permission is resolved from the session — the client never states who
 * is acting (plan §13).
 */

export async function createCustomerAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createCustomer>>>> {
  try {
    const context = await requireContext('CUSTOMER_WRITE');

    const result = await createCustomer(context, rawInput);

    revalidatePath('/customers');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateCustomerAction(
  customerId: string,
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof updateCustomer>>>> {
  try {
    const context = await requireContext('CUSTOMER_WRITE');

    const result = await updateCustomer(context, customerId, rawInput);

    revalidatePath('/customers');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordCustomerPaymentAction(
  rawInput: unknown,
): Promise<
  ActionResult<Awaited<ReturnType<typeof recordCustomerPayment>>>
> {
  try {
    const context = await requireContext('CUSTOMER_PAYMENT');

    const result = await recordCustomerPayment(context, rawInput);

    revalidatePath('/customers');
    revalidatePath('/payments');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function writeOffCustomerBalanceAction(
  rawInput: unknown,
): Promise<
  ActionResult<Awaited<ReturnType<typeof writeOffCustomerBalance>>>
> {
  try {
    const context = await requireContext('CUSTOMER_WRITE_OFF');

    const result = await writeOffCustomerBalance(context, rawInput);

    revalidatePath('/customers');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type {
  CreateCustomerInput,
  RecordCustomerPaymentInput,
  UpdateCustomerInput,
  WriteOffCustomerInput,
};
