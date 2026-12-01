import { Types, type ClientSession } from 'mongoose';
import { ExpenseModel, type ExpenseDoc } from '../models/expense.model';
import { AppError } from '@/modules/common/errors';
import type { AppContext, PaymentMethod } from '@/types/domain';

/**
 * Expense repository (plan §12).
 *
 * An expense reduces the cash account it was paid from and reduces the
 * estimated net profit. It never affects gross profit or COGS (plan R6).
 * A voided expense is retained and marked, never deleted (plan R10).
 */

export interface ExpenseListFilter {
  branchId?: string;
  category?: ExpenseDoc['category'];
  classification?: ExpenseDoc['classification'];
  includeVoided?: boolean;
  from?: Date;
  to?: Date;
}

export interface ExpenseInsertInput {
  branchId: string;
  category: ExpenseDoc['category'];
  classification: ExpenseDoc['classification'];
  amountP: number;
  method: PaymentMethod;
  cashAccountId: string;
  occurredAt?: Date;
  vendor?: string;
  receiptUrl?: string;
  note?: string;
}

/** The expenses of a business, newest first. */
export async function listExpenses(
  context: AppContext,
  filter: ExpenseListFilter = {},
  limit = 200,
): Promise<ExpenseDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.branchId) {
    query.branchId = new Types.ObjectId(filter.branchId);
  }
  if (filter.category) {
    query.category = filter.category;
  }
  if (filter.classification) {
    query.classification = filter.classification;
  }
  if (!filter.includeVoided) {
    query.isVoided = false;
  }
  if (filter.from || filter.to) {
    query.occurredAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }

  return ExpenseModel.find(query)
    .sort({ occurredAt: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<ExpenseDoc[]>;
}

/** A single expense, scoped to the business. */
export async function findExpense(
  context: AppContext,
  expenseId: string,
  session?: ClientSession,
): Promise<ExpenseDoc | null> {
  return ExpenseModel.findOne({
    _id: new Types.ObjectId(expenseId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session ?? null)
    .lean()
    .exec() as unknown as Promise<ExpenseDoc | null>;
}

/** Insert an expense. */
export async function insertExpense(
  context: AppContext,
  input: ExpenseInsertInput,
  session: ClientSession,
): Promise<ExpenseDoc> {
  const [expense] = await ExpenseModel.create(
    [
      {
        branchId: new Types.ObjectId(input.branchId),
        category: input.category,
        classification: input.classification,
        amountP: input.amountP,
        method: input.method,
        cashAccountId: new Types.ObjectId(input.cashAccountId),
        occurredAt: input.occurredAt ?? new Date(),
        vendor: input.vendor,
        receiptUrl: input.receiptUrl,
        note: input.note,
        isVoided: false,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return expense;
}

/**
 * Mark an expense as voided.
 *
 * The original row is retained — the void is a state change, not a deletion
 * (plan R10).
 */
export async function markExpenseVoided(
  context: AppContext,
  expenseId: string,
  voidReason: string,
  session: ClientSession,
): Promise<void> {
  const result = await ExpenseModel.updateOne(
    {
      _id: new Types.ObjectId(expenseId),
      businessId: new Types.ObjectId(context.businessId),
      deletedAt: null,
      isVoided: false,
    },
    { $set: { isVoided: true, voidReason } },
    { session },
  );

  if (result.matchedCount === 0) {
    throw AppError.notFound('Expense not found or already voided.');
  }
}

/**
 * The expense totals for a window, split by classification.
 *
 * Voided expenses are excluded — a voided expense no longer affects profit
 * (plan R6).
 */
export async function sumExpenses(
  context: AppContext,
  range: { from?: Date; to?: Date; branchId?: string },
  session?: ClientSession,
): Promise<{
  operatingP: number;
  otherP: number;
  totalP: number;
  count: number;
}> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
    isVoided: false,
  };

  if (range.branchId) {
    query.branchId = new Types.ObjectId(range.branchId);
  }

  if (range.from || range.to) {
    query.occurredAt = {
      ...(range.from ? { $gte: range.from } : {}),
      ...(range.to ? { $lte: range.to } : {}),
    };
  }

  const [result] = await ExpenseModel.aggregate<{
    operatingP: number;
    otherP: number;
    totalP: number;
    count: number;
  }>([
    { $match: query },
    {
      $group: {
        _id: null,
        operatingP: {
          $sum: {
            $cond: [
              { $eq: ['$classification', 'OPERATING'] },
              '$amountP',
              0,
            ],
          },
        },
        otherP: {
          $sum: {
            $cond: [{ $eq: ['$classification', 'OTHER'] }, '$amountP', 0],
          },
        },
        totalP: { $sum: '$amountP' },
        count: { $sum: 1 },
      },
    },
  ])
    .session(session ?? null)
    .exec();

  return {
    operatingP: result?.operatingP ?? 0,
    otherP: result?.otherP ?? 0,
    totalP: result?.totalP ?? 0,
    count: result?.count ?? 0,
  };
}
