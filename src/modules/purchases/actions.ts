'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  createPurchase,
  receivePurchase,
  type CreatePurchaseInput,
  type ReceivePurchaseInput,
} from '@/modules/purchases/service';
import {
  recordPurchaseReturn,
  recordSupplierPayment,
  type PurchaseReturnInput,
  type SupplierPaymentInput,
} from '@/modules/purchases/returns';
import type { ActionResult } from '@/types/domain';

/**
 * Purchase server actions (plan §10.2).
 *
 * Each action resolves the business and the actor's role from the session —
 * the client never states who is acting or which business it belongs to
 * (plan §13, US-16).
 */

export async function createPurchaseAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createPurchase>>>> {
  try {
    const context = await requireContext('PURCHASE_WRITE');

    const result = await createPurchase(context, rawInput);

    revalidatePath('/purchases');
    revalidatePath('/suppliers');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function receivePurchaseAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof receivePurchase>>>> {
  try {
    const context = await requireContext('PURCHASE_WRITE');

    const result = await receivePurchase(context, rawInput);

    revalidatePath('/purchases');
    revalidatePath('/inventory');
    revalidatePath('/suppliers');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordPurchaseReturnAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof recordPurchaseReturn>>>> {
  try {
    const context = await requireContext('PURCHASE_WRITE');

    const result = await recordPurchaseReturn(context, rawInput);

    revalidatePath('/purchases');
    revalidatePath('/inventory');
    revalidatePath('/suppliers');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordSupplierPaymentAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof recordSupplierPayment>>>> {
  try {
    const context = await requireContext('SUPPLIER_PAYMENT');

    const result = await recordSupplierPayment(context, rawInput);

    revalidatePath('/suppliers');
    revalidatePath('/payments');
    revalidatePath('/dashboard');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type {
  CreatePurchaseInput,
  PurchaseReturnInput,
  ReceivePurchaseInput,
  SupplierPaymentInput,
};
