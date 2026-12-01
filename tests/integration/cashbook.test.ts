import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';
import {
  clearTestDatabase,
  seedTestBusiness,
  startTestDatabase,
  stopTestDatabase,
} from './harness';
import {
  createCashAccount,
  recordCashMovement,
  reconcileCashDay,
  getCashDaySummary,
  getCashbook,
  reconcileAccountBalance,
} from '@/modules/payments/service';
import { createExpense, voidExpense, getExpenseTotals } from '@/modules/expenses/service';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { PaymentModel } from '@/db/models/payment.model';
import { ExpenseModel } from '@/db/models/expense.model';
import { CashReconciliationModel } from '@/db/models/cash-reconciliation.model';
import { addDays, toBusinessDay } from '@/modules/common/dates';

/**
 * Cashbook, reconciliation and expenses (plan §8.8, US-11, US-12, M19, M20).
 */

beforeAll(async () => {
  await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase();
});

afterEach(async () => {
  await clearTestDatabase();
});

/** The cash account balance of the fixture's cash account. */
async function cashBalance(cashAccountId: string): Promise<number> {
  const account = await CashAccountModel.findById(cashAccountId).lean().exec();
  return account?.balanceP ?? 0;
}

describe('recordCashMovement', () => {
  it('raises the balance on an IN and lowers it on an OUT', async () => {
    const fixture = await seedTestBusiness();
    const before = await cashBalance(fixture.cashAccountId);

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 5_000,
      note: 'Owner capital',
    });

    expect(await cashBalance(fixture.cashAccountId)).toBe(before + 5_000);

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'OUT',
      method: 'CASH',
      amountP: 2_000,
      note: 'Withdrawal',
    });

    expect(await cashBalance(fixture.cashAccountId)).toBe(before + 3_000);
  });

  it('writes a payment row so the cashbook is complete', async () => {
    const fixture = await seedTestBusiness();

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 5_000,
    });

    const payments = await getCashbook(fixture.context);
    expect(payments).toHaveLength(1);
    expect(payments[0].direction).toBe('IN');
    expect(payments[0].amountP).toBe(5_000);
  });

  it('rejects an unknown cash account', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      recordCashMovement(fixture.context, {
        branchId: fixture.branchId,
        cashAccountId: '507f1f77bcf86cd799439011',
        direction: 'IN',
        method: 'CASH',
        amountP: 5_000,
      }),
    ).rejects.toThrow();
  });

  it('keeps the cached balance equal to the opening balance plus the payments', async () => {
    const fixture = await seedTestBusiness();

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 5_000,
    });

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'OUT',
      method: 'CASH',
      amountP: 1_500,
    });

    const reconciliation = await reconcileAccountBalance(
      fixture.context,
      fixture.cashAccountId,
    );

    expect(reconciliation.driftP).toBe(0);
  });
});

describe('createCashAccount', () => {
  it('creates an account with its opening balance', async () => {
    const fixture = await seedTestBusiness();

    const account = await createCashAccount(fixture.context, {
      branchId: fixture.branchId,
      name: 'bKash Merchant',
      type: 'MFS',
      provider: 'BKASH',
      openingBalanceP: 12_000,
    });

    expect(account.balanceP).toBe(12_000);

    const stored = await CashAccountModel.findById(account.cashAccountId)
      .lean()
      .exec();
    expect(stored?.type).toBe('MFS');
    expect(stored?.provider).toBe('BKASH');
    expect(stored?.isActive).toBe(true);
  });
});

describe('reconcileCashDay (US-11)', () => {
  it('stores the variance between the counted and the expected cash', async () => {
    const fixture = await seedTestBusiness();
    const today = toBusinessDay(new Date());

    // Put a known amount in the account.
    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 10_000,
    });

    const expected = await cashBalance(fixture.cashAccountId);

    const result = await reconcileCashDay(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      date: today,
      countedP: expected - 50,
      note: 'Fifty taka short',
    });

    expect(result.expectedClosingP).toBe(expected);
    expect(result.countedP).toBe(expected - 50);
    expect(result.varianceP).toBe(-50);
    expect(result.isClosed).toBe(true);

    const record = await CashReconciliationModel.findOne({
      date: today,
    })
      .lean()
      .exec();
    expect(record?.varianceP).toBe(-50);
    expect(record?.note).toBe('Fifty taka short');
  });

  it('reports the day summary after closing', async () => {
    const fixture = await seedTestBusiness();
    const today = toBusinessDay(new Date());

    await reconcileCashDay(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      date: today,
      countedP: 1_000,
    });

    const summary = await getCashDaySummary(
      fixture.context,
      fixture.cashAccountId,
      today,
    );

    expect(summary.isClosed).toBe(true);
    expect(summary.countedP).toBe(1_000);
    expect(summary.varianceP).not.toBeNull();
  });

  it('leaves an open day without a reconciliation', async () => {
    const fixture = await seedTestBusiness();
    const today = toBusinessDay(new Date());

    const summary = await getCashDaySummary(
      fixture.context,
      fixture.cashAccountId,
      today,
    );

    expect(summary.isClosed).toBe(false);
    expect(summary.countedP).toBeNull();
  });

  it('separates the opening balance from the day movement', async () => {
    const fixture = await seedTestBusiness();
    const today = toBusinessDay(new Date());

    const before = await cashBalance(fixture.cashAccountId);

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 3_000,
      occurredAt: new Date(`${today}T12:00:00.000+06:00`),
    });

    const summary = await getCashDaySummary(
      fixture.context,
      fixture.cashAccountId,
      today,
    );

    expect(summary.openingP).toBe(before);
    expect(summary.cashInP).toBe(3_000);
    expect(summary.expectedClosingP).toBe(before + 3_000);
  });
});

describe('createExpense (US-12)', () => {
  it('takes the money out of the cash account', async () => {
    const fixture = await seedTestBusiness();
    const before = await cashBalance(fixture.cashAccountId);

    const expense = await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      vendor: 'Landlord',
    });

    expect(expense.amountP).toBe(8_000);
    expect(await cashBalance(fixture.cashAccountId)).toBe(before - 8_000);

    // The expense is also a cashbook entry.
    const payments = await PaymentModel.find({
      entityType: 'EXPENSE',
    })
      .lean()
      .exec();
    expect(payments).toHaveLength(1);
    expect(payments[0].direction).toBe('OUT');
  });

  it('counts the expense in the operating total', async () => {
    const fixture = await seedTestBusiness();

    await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'OTHER',
      classification: 'OTHER',
      amountP: 2_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    const totals = await getExpenseTotals(fixture.context, {});

    expect(totals.operatingP).toBe(8_000);
    expect(totals.otherP).toBe(2_000);
    expect(totals.totalP).toBe(10_000);
    expect(totals.count).toBe(2);
  });

  it('rejects an expense with no amount', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      createExpense(fixture.context, {
        branchId: fixture.branchId,
        category: 'RENT',
        amountP: 0,
        method: 'CASH',
        cashAccountId: fixture.cashAccountId,
      }),
    ).rejects.toThrow();
  });
});

describe('voidExpense (US-12 AC-5)', () => {
  it('returns the money and keeps the original row', async () => {
    const fixture = await seedTestBusiness();
    const before = await cashBalance(fixture.cashAccountId);

    const expense = await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    expect(await cashBalance(fixture.cashAccountId)).toBe(before - 8_000);

    await voidExpense(fixture.context, {
      expenseId: expense.expenseId,
      reason: 'Recorded on the wrong account',
    });

    expect(await cashBalance(fixture.cashAccountId)).toBe(before);

    // The original row is retained and marked voided.
    const stored = await ExpenseModel.findById(expense.expenseId)
      .lean()
      .exec();
    expect(stored).not.toBeNull();
    expect(stored?.isVoided).toBe(true);
    expect(stored?.voidReason).toBe('Recorded on the wrong account');
  });

  it('removes the voided expense from the profit totals', async () => {
    const fixture = await seedTestBusiness();

    const expense = await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    await voidExpense(fixture.context, {
      expenseId: expense.expenseId,
      reason: 'Duplicate entry',
    });

    const totals = await getExpenseTotals(fixture.context, {});

    expect(totals.operatingP).toBe(0);
    expect(totals.totalP).toBe(0);
    expect(totals.count).toBe(0);
  });

  it('refuses to void the same expense twice', async () => {
    const fixture = await seedTestBusiness();

    const expense = await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    await voidExpense(fixture.context, {
      expenseId: expense.expenseId,
      reason: 'Duplicate entry',
    });

    await expect(
      voidExpense(fixture.context, {
        expenseId: expense.expenseId,
        reason: 'Voided again by mistake',
      }),
    ).rejects.toThrow();
  });

  it('requires a reason to void', async () => {
    const fixture = await seedTestBusiness();

    const expense = await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 8_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    await expect(
      voidExpense(fixture.context, {
        expenseId: expense.expenseId,
        reason: '',
      }),
    ).rejects.toThrow();
  });
});

describe('cash reconciliation across days', () => {
  it('keeps each day separate', async () => {
    const fixture = await seedTestBusiness();
    const today = toBusinessDay(new Date());
    const yesterday = addDays(today, -1);

    await recordCashMovement(fixture.context, {
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      direction: 'IN',
      method: 'CASH',
      amountP: 4_000,
      occurredAt: new Date(`${yesterday}T12:00:00.000+06:00`),
    });

    const yesterdaySummary = await getCashDaySummary(
      fixture.context,
      fixture.cashAccountId,
      yesterday,
    );

    expect(yesterdaySummary.cashInP).toBe(4_000);

    const todaySummary = await getCashDaySummary(
      fixture.context,
      fixture.cashAccountId,
      today,
    );

    expect(todaySummary.cashInP).toBe(0);
  });
});
