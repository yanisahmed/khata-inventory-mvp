import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  listCashAccounts,
  findCashAccount,
  insertCashAccount,
  listPayments,
  sumCashMovements,
  expectedClosingBalance,
  findReconciliation,
  upsertReconciliation,
  listReconciliations,
  reconcileCashAccount,
  type PaymentListFilter,
} from '@/db/repositories/payment.repository';
import { insertPayment, adjustCashAccount } from '@/db/repositories/sale.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { startOfBusinessDay, endOfBusinessDay, toBusinessDay } from '@/modules/common/dates';
import type { AppContext } from '@/types/domain';

/**
 * Cashbook, cash accounts and daily reconciliation (plan §8.4, US-11, M19).
 *
 * The cashbook is the list of `Payment` rows. The account balance is a cache
 * of the opening balance plus those rows, and the reconciliation compares the
 * counted cash with the expected closing balance derived from the same rows
 * (plan §11.5).
 */

export const CreateCashAccountInput = z.object({
  branchId: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1, 'The account name is required').max(120),
  type: z.enum(['CASH', 'BANK', 'MFS']),
  provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
  openingBalanceP: z.number().int().min(0).default(0),
});

export type CreateCashAccountInput = z.infer<typeof CreateCashAccountInput>;

export const RecordCashMovementInput = z.object({
  branchId: z.string().min(1),
  cashAccountId: z.string().min(1),
  direction: z.enum(['IN', 'OUT']),
  method: z.enum(['CASH', 'BANK', 'MFS']),
  provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
  amountP: z.number().int().positive(),
  referenceNo: z.string().max(64).optional(),
  note: z.string().max(500).optional(),
  occurredAt: z.coerce.date().optional(),
});

export type RecordCashMovementInput = z.infer<
  typeof RecordCashMovementInput
>;

export const ReconcileCashDayInput = z.object({
  branchId: z.string().min(1),
  cashAccountId: z.string().min(1),
  /** Business-local day string, 'YYYY-MM-DD'. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  countedP: z.number().int(),
  note: z.string().max(500).optional(),
});

export type ReconcileCashDayInput = z.infer<typeof ReconcileCashDayInput>;

/**
 * Create a cash account with an opening balance.
 *
 * The opening balance is the first thing the account holds; every later
 * movement is a `Payment` row.
 */
export async function createCashAccount(
  context: AppContext,
  rawInput: unknown,
): Promise<{ cashAccountId: string; name: string; balanceP: number }> {
  await connectToDatabase();

  const parsed = CreateCashAccountInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The account details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const account = await insertCashAccount(
      context,
      {
        branchId: input.branchId ?? null,
        name: input.name,
        type: input.type,
        provider: input.provider,
        openingBalanceP: input.openingBalanceP,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'CashAccount',
        entityId: String(account._id),
        summary: `Cash account ${input.name} created`,
        after: { name: input.name, openingBalanceP: input.openingBalanceP },
      },
      session,
    );

    return {
      cashAccountId: String(account._id),
      name: account.name,
      balanceP: account.balanceP,
    };
  });
}

/**
 * Record a manual cash movement.
 *
 * Capital contributions and withdrawals are ordinary payments with no
 * customer or supplier behind them.
 */
export async function recordCashMovement(
  context: AppContext,
  rawInput: unknown,
): Promise<{ paymentId: string; balanceAfterP: number }> {
  await connectToDatabase();

  const parsed = RecordCashMovementInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The entry details are not valid.',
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

    await insertPayment(
      context,
      {
        branchId: input.branchId,
        direction: input.direction,
        method: input.method,
        provider: input.provider,
        amountP: input.amountP,
        cashAccountId: input.cashAccountId,
        entityType: 'OTHER',
        referenceType: 'MANUAL',
        referenceNo: input.referenceNo,
        occurredAt: input.occurredAt,
        note: input.note,
      },
      session,
    );

    // An IN raises the balance; an OUT lowers it.
    const delta = input.direction === 'IN' ? input.amountP : -input.amountP;
    await adjustCashAccount(context, input.cashAccountId, delta, session);

    await recordAudit(
      context,
      {
        action: 'PAYMENT',
        entityType: 'CashAccount',
        entityId: input.cashAccountId,
        summary: `Manual cash ${input.direction === 'IN' ? 'in' : 'out'} — ${input.amountP} poisha`,
        after: {
          direction: input.direction,
          amountP: input.amountP,
          cashAccountId: input.cashAccountId,
        },
        branchId: input.branchId,
      },
      session,
    );

    return {
      paymentId: '',
      balanceAfterP: account.balanceP + delta,
    };
  });
}

export interface CashDaySummary {
  date: string;
  cashAccountId: string;
  cashAccountName: string;
  openingP: number;
  cashInP: number;
  cashOutP: number;
  expectedClosingP: number;
  countedP: number | null;
  varianceP: number | null;
  isClosed: boolean;
  note?: string;
}

/**
 * The summary of a cash day for one account.
 *
 * The expected closing balance is derived from the payment rows, so the
 * counted cash can be compared with what the books say should be there
 * (US-11).
 */
export async function getCashDaySummary(
  context: AppContext,
  cashAccountId: string,
  date: string,
): Promise<CashDaySummary> {
  const account = await findCashAccount(context, cashAccountId);

  if (!account) {
    throw AppError.notFound('Cash account not found.');
  }

  const dayStart = startOfBusinessDay(date);
  const dayEnd = endOfBusinessDay(date);

  const expected = await expectedClosingBalance(
    context,
    cashAccountId,
    dayStart,
    dayEnd,
  );

  const reconciliation = await findReconciliation(
    context,
    String(account.branchId ?? ''),
    cashAccountId,
    date,
  );

  return {
    date,
    cashAccountId,
    cashAccountName: account.name,
    openingP: expected.openingP,
    cashInP: expected.inP,
    cashOutP: expected.outP,
    expectedClosingP: expected.expectedClosingP,
    countedP: reconciliation?.countedP ?? null,
    varianceP: reconciliation?.varianceP ?? null,
    isClosed: reconciliation !== null,
    note: reconciliation?.note,
  };
}

/**
 * Reconcile (close) a cash day.
 *
 * The variance is `counted − expected` and is stored with the day so the
 * difference is auditable later (US-11).
 */
export async function reconcileCashDay(
  context: AppContext,
  rawInput: unknown,
): Promise<CashDaySummary> {
  await connectToDatabase();

  const parsed = ReconcileCashDayInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The reconciliation details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const account = await findCashAccount(context, input.cashAccountId, session);

    if (!account) {
      throw AppError.notFound('Cash account not found.');
    }

    const dayStart = startOfBusinessDay(input.date);
    const dayEnd = endOfBusinessDay(input.date);

    const expected = await expectedClosingBalance(
      context,
      input.cashAccountId,
      dayStart,
      dayEnd,
      session,
    );

    const varianceP = input.countedP - expected.expectedClosingP;

    await upsertReconciliation(
      context,
      {
        branchId: input.branchId,
        cashAccountId: input.cashAccountId,
        date: input.date,
        openingP: expected.openingP,
        expectedClosingP: expected.expectedClosingP,
        countedP: input.countedP,
        varianceP,
        note: input.note,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'RECONCILE',
        entityType: 'CashReconciliation',
        entityId: input.cashAccountId,
        summary: `Reconciled ${account.name} for ${input.date} — variance ${varianceP} poisha`,
        after: {
          date: input.date,
          expectedClosingP: expected.expectedClosingP,
          countedP: input.countedP,
          varianceP,
        },
        branchId: input.branchId,
      },
      session,
    );

    return {
      date: input.date,
      cashAccountId: input.cashAccountId,
      cashAccountName: account.name,
      openingP: expected.openingP,
      cashInP: expected.inP,
      cashOutP: expected.outP,
      expectedClosingP: expected.expectedClosingP,
      countedP: input.countedP,
      varianceP,
      isClosed: true,
      note: input.note,
    };
  });
}

/** The cashbook entries for a business. */
export async function getCashbook(
  context: AppContext,
  filter: PaymentListFilter = {},
): ReturnType<typeof listPayments> {
  return listPayments(context, filter);
}

/** The cash accounts of the business. */
export async function getCashAccounts(
  context: AppContext,
  filter: { branchId?: string; includeInactive?: boolean } = {},
): ReturnType<typeof listCashAccounts> {
  return listCashAccounts(context, filter);
}

/** The movement totals for an account over a window. */
export async function getAccountMovements(
  context: AppContext,
  cashAccountId: string,
  range: { from?: Date; to?: Date },
): ReturnType<typeof sumCashMovements> {
  return sumCashMovements(context, cashAccountId, range);
}

/** The reconciliation history of a branch. */
export async function getReconciliationHistory(
  context: AppContext,
  branchId: string,
): ReturnType<typeof listReconciliations> {
  return listReconciliations(context, branchId);
}

/**
 * Compare the cached account balance with the opening balance plus the
 * payments. A non-zero drift means a write escaped the transaction.
 */
export async function reconcileAccountBalance(
  context: AppContext,
  cashAccountId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  return reconcileCashAccount(context, cashAccountId);
}

/** Today's business-local day string. */
export function today(): string {
  return toBusinessDay(new Date());
}
