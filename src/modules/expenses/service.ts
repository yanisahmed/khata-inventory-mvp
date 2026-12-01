import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  listExpenses,
  findExpense,
  insertExpense,
  markExpenseVoided,
  sumExpenses,
  type ExpenseListFilter,
} from '@/db/repositories/expense.repository';
import { insertPayment, adjustCashAccount } from '@/db/repositories/sale.repository';
import { findCashAccount } from '@/db/repositories/payment.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Expenses (plan §8.8, US-12, M20).
 *
 * An expense takes money out of the cash account it was paid from and
 * reduces the estimated net profit. It never touches gross profit or COGS
 * (plan R6).
 *
 * Voiding an expense reverses it — the money comes back to the cash account
 * and the original row is retained and marked (plan R10).
 */

export const CreateExpenseInput = z.object({
  branchId: z.string().min(1),
  category: z.enum([
    'RENT',
    'SALARY',
    'UTILITIES',
    'TRANSPORT',
    'PACKAGING',
    'MARKETING',
    'MAINTENANCE',
    'TAX',
    'OTHER',
  ]),
  /** OPERATING expenses hit the estimated net profit; OTHER are shown apart. */
  classification: z.enum(['OPERATING', 'OTHER']).default('OPERATING'),
  amountP: z.number().int().positive(),
  method: z.enum(['CASH', 'BANK', 'MFS']),
  cashAccountId: z.string().min(1),
  occurredAt: z.coerce.date().optional(),
  vendor: z.string().trim().max(120).optional(),
  note: z.string().max(500).optional(),
});

export type CreateExpenseInput = z.infer<typeof CreateExpenseInput>;

export const VoidExpenseInput = z.object({
  expenseId: z.string().min(1),
  reason: z.string().trim().min(3, 'A reason is required to void an expense.').max(500),
});

export type VoidExpenseInput = z.infer<typeof VoidExpenseInput>;

export interface CreatedExpense {
  expenseId: string;
  amountP: number;
  category: CreateExpenseInput['category'];
}

/**
 * Record an expense.
 *
 * The money leaves the cash account in the same transaction that writes the
 * expense, so the cash position and the profit figure can never disagree.
 */
export async function createExpense(
  context: AppContext,
  rawInput: unknown,
): Promise<CreatedExpense> {
  await connectToDatabase();

  const parsed = CreateExpenseInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The expense details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const account = await findCashAccount(context, input.cashAccountId, session);

    if (!account) {
      throw AppError.notFound('Cash account not found.');
    }

    if (!account.isActive) {
      throw AppError.validation('This cash account is not active.');
    }

    const expense = await insertExpense(
      context,
      {
        branchId: input.branchId,
        category: input.category,
        classification: input.classification,
        amountP: input.amountP,
        method: input.method,
        cashAccountId: input.cashAccountId,
        occurredAt: input.occurredAt,
        vendor: input.vendor,
        note: input.note,
      },
      session,
    );

    // The expense is a cash outflow — it is recorded as a payment so the
    // cashbook stays the single source of truth for money movements.
    await insertPayment(
      context,
      {
        branchId: input.branchId,
        direction: 'OUT',
        method: input.method,
        amountP: input.amountP,
        cashAccountId: input.cashAccountId,
        entityType: 'EXPENSE',
        entityId: String(expense._id),
        referenceType: 'MANUAL',
        occurredAt: input.occurredAt,
        note: input.vendor ?? input.note,
      },
      session,
    );

    await adjustCashAccount(context, input.cashAccountId, -input.amountP, session);

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'Expense',
        entityId: String(expense._id),
        summary: `Expense ${input.category} — ${input.amountP} poisha`,
        after: {
          category: input.category,
          classification: input.classification,
          amountP: input.amountP,
          cashAccountId: input.cashAccountId,
        },
        branchId: input.branchId,
      },
      session,
    );

    return {
      expenseId: String(expense._id),
      amountP: input.amountP,
      category: input.category,
    };
  });
}

/**
 * Void an expense.
 *
 * The money comes back to the cash account and the expense is marked voided —
 * the original row is never deleted (plan R10, US-12 AC-5).
 */
export async function voidExpense(
  context: AppContext,
  rawInput: unknown,
): Promise<{ expenseId: string; isVoided: true }> {
  await connectToDatabase();

  const parsed = VoidExpenseInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The void details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const { expenseId, reason } = parsed.data;

  return withTx(async (session) => {
    const expense = await findExpense(context, expenseId, session);

    if (!expense) {
      throw AppError.notFound('Expense not found.');
    }

    if (expense.isVoided) {
      throw AppError.conflict('This expense has already been voided.');
    }

    // The reversal is its own payment row — the original is kept (plan R10).
    await insertPayment(
      context,
      {
        branchId: String(expense.branchId),
        direction: 'IN',
        method: expense.method,
        amountP: expense.amountP,
        cashAccountId: String(expense.cashAccountId),
        entityType: 'EXPENSE',
        entityId: String(expense._id),
        referenceType: 'MANUAL',
        referenceNo: `VOID-EXP-${String(expense._id).slice(-6).toUpperCase()}`,
        note: reason,
      },
      session,
    );

    await adjustCashAccount(
      context,
      String(expense.cashAccountId),
      expense.amountP,
      session,
    );

    await markExpenseVoided(context, expenseId, reason, session);

    await recordAudit(
      context,
      {
        action: 'VOID',
        entityType: 'Expense',
        entityId: String(expense._id),
        summary: `Voided expense ${expense.category} — ${expense.amountP} poisha: ${reason}`,
        before: { isVoided: false, amountP: expense.amountP },
        after: { isVoided: true },
        branchId: String(expense.branchId),
      },
      session,
    );

    return { expenseId, isVoided: true };
  });
}

/** The expenses of the business. */
export async function getExpenses(
  context: AppContext,
  filter: ExpenseListFilter = {},
): ReturnType<typeof listExpenses> {
  return listExpenses(context, filter);
}

/** A single expense. */
export async function getExpense(
  context: AppContext,
  expenseId: string,
): ReturnType<typeof findExpense> {
  return findExpense(context, expenseId);
}

/**
 * The expense totals for a window, split by classification.
 *
 * Operating expenses reduce the estimated net profit; other expenses are
 * recorded separately (plan §11.5).
 */
export async function getExpenseTotals(
  context: AppContext,
  range: { from?: Date; to?: Date; branchId?: string },
): ReturnType<typeof sumExpenses> {
  return sumExpenses(context, range);
}
