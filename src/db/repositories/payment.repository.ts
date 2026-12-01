import { Types, type ClientSession } from 'mongoose';
import {
  CashAccountModel,
  type CashAccountDoc,
} from '../models/cash-account.model';
import {
  PaymentModel,
  type PaymentDoc,
} from '../models/payment.model';
import {
  CashReconciliationModel,
  type CashReconciliationDoc,
} from '../models/cash-reconciliation.model';
import { AppError } from '@/modules/common/errors';
import type { AppContext, PaymentMethod, MfsProvider } from '@/types/domain';

/**
 * Cash account, payment and reconciliation repository (plan §12).
 *
 * The cashbook reads the `Payment` rows; the account balance is a cache of
 * the opening balance plus the sum of those payments. The reconciliation
 * compares the counted cash with the expected closing balance derived from
 * the same rows.
 */

export interface PaymentListFilter {
  branchId?: string;
  cashAccountId?: string;
  entityType?: 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE' | 'OTHER';
  entityId?: string;
  direction?: 'IN' | 'OUT';
  method?: PaymentMethod;
  from?: Date;
  to?: Date;
}

/** The cash accounts of a business. */
export async function listCashAccounts(
  context: AppContext,
  filter: { branchId?: string; includeInactive?: boolean } = {},
): Promise<CashAccountDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.branchId) {
    query.branchId = new Types.ObjectId(filter.branchId);
  }

  if (!filter.includeInactive) {
    query.isActive = true;
  }

  return CashAccountModel.find(query)
    .sort({ name: 1 })
    .lean()
    .exec() as unknown as Promise<CashAccountDoc[]>;
}

/** A single cash account, scoped to the business. */
export async function findCashAccount(
  context: AppContext,
  cashAccountId: string,
  session?: ClientSession,
): Promise<CashAccountDoc | null> {
  return CashAccountModel.findOne({
    _id: new Types.ObjectId(cashAccountId),
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .session(session ?? null)
    .lean()
    .exec() as unknown as Promise<CashAccountDoc | null>;
}

/** Create a cash account with its opening balance. */
export async function insertCashAccount(
  context: AppContext,
  input: {
    branchId?: string | null;
    name: string;
    type: PaymentMethod;
    provider?: MfsProvider;
    openingBalanceP: number;
  },
  session: ClientSession,
): Promise<CashAccountDoc> {
  const [account] = await CashAccountModel.create(
    [
      {
        branchId: input.branchId
          ? new Types.ObjectId(input.branchId)
          : null,
        name: input.name,
        type: input.type,
        provider: input.provider,
        balanceP: input.openingBalanceP,
        openingBalanceP: input.openingBalanceP,
        isActive: true,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return account;
}

/** The payment rows of a business, newest first. */
export async function listPayments(
  context: AppContext,
  filter: PaymentListFilter = {},
  limit = 200,
): Promise<PaymentDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.branchId) {
    query.branchId = new Types.ObjectId(filter.branchId);
  }
  if (filter.cashAccountId) {
    query.cashAccountId = new Types.ObjectId(filter.cashAccountId);
  }
  if (filter.entityType) {
    query.entityType = filter.entityType;
  }
  if (filter.entityId) {
    query.entityId = new Types.ObjectId(filter.entityId);
  }
  if (filter.direction) {
    query.direction = filter.direction;
  }
  if (filter.method) {
    query.method = filter.method;
  }
  if (filter.from || filter.to) {
    query.occurredAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }

  return PaymentModel.find(query)
    .sort({ occurredAt: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<PaymentDoc[]>;
}

/**
 * The movement totals for a cash account over a window.
 *
 * `inP` and `outP` are the gross amounts; the net is what the balance moves
 * by.
 */
export async function sumCashMovements(
  context: AppContext,
  cashAccountId: string,
  range: { from?: Date; to?: Date },
  session?: ClientSession,
): Promise<{ inP: number; outP: number; netP: number }> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    cashAccountId: new Types.ObjectId(cashAccountId),
    deletedAt: null,
  };

  if (range.from || range.to) {
    query.occurredAt = {
      ...(range.from ? { $gte: range.from } : {}),
      ...(range.to ? { $lte: range.to } : {}),
    };
  }

  const [result] = await PaymentModel.aggregate<{
    inP: number;
    outP: number;
  }>([
    { $match: query },
    {
      $group: {
        _id: null,
        inP: {
          $sum: {
            $cond: [{ $eq: ['$direction', 'IN'] }, '$amountP', 0],
          },
        },
        outP: {
          $sum: {
            $cond: [{ $eq: ['$direction', 'OUT'] }, '$amountP', 0],
          },
        },
      },
    },
  ])
    .session(session ?? null)
    .exec();

  const inP = result?.inP ?? 0;
  const outP = result?.outP ?? 0;

  return { inP, outP, netP: inP - outP };
}

/**
 * The expected cash position of an account at the end of a day.
 *
 * The opening balance is the account's balance before the day started, which
 * is the current balance minus the net movement of the day.
 */
export async function expectedClosingBalance(
  context: AppContext,
  cashAccountId: string,
  dayStart: Date,
  dayEnd: Date,
  session?: ClientSession,
): Promise<{ openingP: number; inP: number; outP: number; expectedClosingP: number }> {
  const account = await findCashAccount(context, cashAccountId, session);

  if (!account) {
    throw AppError.notFound('Cash account not found.');
  }

  const movements = await sumCashMovements(
    context,
    cashAccountId,
    { from: dayStart, to: dayEnd },
    session,
  );

  const openingP = account.balanceP - movements.netP;

  return {
    openingP,
    inP: movements.inP,
    outP: movements.outP,
    expectedClosingP: account.balanceP,
  };
}

/** The reconciliation record for a day, or null when the day is open. */
export async function findReconciliation(
  context: AppContext,
  branchId: string,
  cashAccountId: string,
  date: string,
): Promise<CashReconciliationDoc | null> {
  return CashReconciliationModel.findOne({
    businessId: new Types.ObjectId(context.businessId),
    branchId: new Types.ObjectId(branchId),
    cashAccountId: new Types.ObjectId(cashAccountId),
    date,
  })
    .lean()
    .exec() as unknown as Promise<CashReconciliationDoc | null>;
}

/** Write the reconciliation record for a day. */
export async function upsertReconciliation(
  context: AppContext,
  input: {
    branchId: string;
    cashAccountId: string;
    date: string;
    openingP: number;
    expectedClosingP: number;
    countedP: number;
    varianceP: number;
    note?: string;
  },
  session: ClientSession,
): Promise<CashReconciliationDoc> {
  const record = await CashReconciliationModel.findOneAndUpdate(
    {
      businessId: new Types.ObjectId(context.businessId),
      branchId: new Types.ObjectId(input.branchId),
      cashAccountId: new Types.ObjectId(input.cashAccountId),
      date: input.date,
    },
    {
      $set: {
        openingP: input.openingP,
        expectedClosingP: input.expectedClosingP,
        countedP: input.countedP,
        varianceP: input.varianceP,
        note: input.note,
        closedBy: new Types.ObjectId(context.userId),
        closedAt: new Date(),
      },
      $setOnInsert: {
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    },
    { session, upsert: true, returnDocument: 'after' },
  );

  return record;
}

/** The reconciliation records of a branch, newest first. */
export async function listReconciliations(
  context: AppContext,
  branchId: string,
  limit = 100,
): Promise<CashReconciliationDoc[]> {
  return CashReconciliationModel.find({
    businessId: new Types.ObjectId(context.businessId),
    branchId: new Types.ObjectId(branchId),
    deletedAt: null,
  })
    .sort({ date: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<CashReconciliationDoc[]>;
}

/**
 * Compare the cached account balance with the opening balance plus the
 * payments. A non-zero drift means a write escaped the transaction
 * (plan §11.5).
 */
export async function reconcileCashAccount(
  context: AppContext,
  cashAccountId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  const account = await findCashAccount(context, cashAccountId);

  if (!account) {
    throw AppError.notFound('Cash account not found.');
  }

  const movements = await sumCashMovements(context, cashAccountId, {});
  const computedP = account.openingBalanceP + movements.netP;

  return {
    cachedP: account.balanceP,
    computedP,
    driftP: account.balanceP - computedP,
  };
}
