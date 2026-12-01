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
  createCustomer,
  recordCustomerPayment,
  updateCustomer,
  writeOffCustomerBalance,
} from '@/modules/customers/service';
import { getReceivablesAging } from '@/modules/customers/aging';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { CustomerModel } from '@/db/models/customer.model';
import { PaymentModel } from '@/db/models/payment.model';

/**
 * Customer khata (plan §11.3, US-04, US-05).
 *
 * The balance is only ever moved by a ledger entry — these tests hold the
 * customer ledger and the cached balance to that rule.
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

/** The cached balance on the customer document. */
async function cachedBalance(customerId: string): Promise<number> {
  const customer = await CustomerModel.findById(customerId).lean().exec();
  return customer?.balanceP ?? 0;
}

/** The cash account balance. */
async function cashBalance(cashAccountId: string): Promise<number> {
  const account = await CashAccountModel.findById(cashAccountId).lean().exec();
  return account?.balanceP ?? 0;
}

describe('createCustomer', () => {
  it('creates a customer with no balance', async () => {
    const fixture = await seedTestBusiness();

    const created = await createCustomer(fixture.context, {
      name: 'রহিম উদ্দিন',
      phone: '01711000001',
    });

    expect(created.name).toBe('রহিম উদ্দিন');
    expect(created.balanceP).toBe(0);
    expect(await cachedBalance(created.customerId)).toBe(0);
  });

  it('records the opening balance as a ledger entry', async () => {
    const fixture = await seedTestBusiness();

    const created = await createCustomer(fixture.context, {
      name: 'সেলিম মিয়া',
      openingBalanceP: 2_500,
    });

    expect(created.balanceP).toBe(2_500);
    expect(await cachedBalance(created.customerId)).toBe(2_500);

    // The ledger and the cached balance agree — no drift.
    const aging = await getReceivablesAging(fixture.context);
    expect(aging.totalP).toBe(2_500);
  });

  it('rejects a customer with no name', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      createCustomer(fixture.context, { name: '   ' }),
    ).rejects.toThrow(/not valid/i);
  });
});

describe('recordCustomerPayment', () => {
  it('raises the cash and lowers the receivable together', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'জব্বার হোসেন',
      openingBalanceP: 5_000,
    });

    const cashBefore = await cashBalance(fixture.cashAccountId);

    const result = await recordCustomerPayment(fixture.context, {
      customerId: customer.customerId,
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      method: 'CASH',
      amountP: 2_000,
    });

    expect(result.balanceAfterP).toBe(3_000);
    expect(await cachedBalance(customer.customerId)).toBe(3_000);
    expect(await cashBalance(fixture.cashAccountId)).toBe(cashBefore + 2_000);
  });

  it('writes a payment row against the customer', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'আমিনা বেগম',
      openingBalanceP: 1_000,
    });

    await recordCustomerPayment(fixture.context, {
      customerId: customer.customerId,
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      method: 'CASH',
      amountP: 400,
    });

    const payment = await PaymentModel.findOne({
      entityType: 'CUSTOMER',
      entityId: customer.customerId,
    })
      .lean()
      .exec();

    expect(payment).not.toBeNull();
    expect(payment?.amountP).toBe(400);
    expect(payment?.direction).toBe('IN');
  });

  it('refuses a payment larger than the outstanding balance', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'নুরুল ইসলাম',
      openingBalanceP: 500,
    });

    await expect(
      recordCustomerPayment(fixture.context, {
        customerId: customer.customerId,
        branchId: fixture.branchId,
        cashAccountId: fixture.cashAccountId,
        method: 'CASH',
        amountP: 900,
      }),
    ).rejects.toThrow(/larger than the outstanding balance/i);
  });

  it('keeps the ledger and the cached balance in step', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'রহিম উদ্দিন',
      openingBalanceP: 3_000,
    });

    await recordCustomerPayment(fixture.context, {
      customerId: customer.customerId,
      branchId: fixture.branchId,
      cashAccountId: fixture.cashAccountId,
      method: 'CASH',
      amountP: 1_200,
    });

    const aging = await getReceivablesAging(fixture.context);

    expect(aging.totalP).toBe(1_800);
    expect(await cachedBalance(customer.customerId)).toBe(1_800);
  });
});

describe('writeOffCustomerBalance', () => {
  it('reduces the balance through a ledger entry', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'Sample Name',
      openingBalanceP: 4_000,
    });

    const result = await writeOffCustomerBalance(fixture.context, {
      customerId: customer.customerId,
      amountP: 1_000,
      reason: 'Uncollectible debt',
    });

    expect(result.balanceAfterP).toBe(3_000);
    expect(await cachedBalance(customer.customerId)).toBe(3_000);
  });

  it('refuses a write-off larger than the balance', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'Sample Name',
      openingBalanceP: 200,
    });

    await expect(
      writeOffCustomerBalance(fixture.context, {
        customerId: customer.customerId,
        amountP: 500,
        reason: 'Too much',
      }),
    ).rejects.toThrow(/larger than the outstanding balance/i);
  });

  it('requires a reason', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'Sample Name',
      openingBalanceP: 200,
    });

    await expect(
      writeOffCustomerBalance(fixture.context, {
        customerId: customer.customerId,
        amountP: 100,
        reason: 'x',
      }),
    ).rejects.toThrow(/not valid/i);
  });
});

describe('updateCustomer', () => {
  it('changes the profile but never the balance', async () => {
    const fixture = await seedTestBusiness();

    const customer = await createCustomer(fixture.context, {
      name: 'পুরনো নাম',
      openingBalanceP: 1_500,
    });

    const updated = await updateCustomer(fixture.context, customer.customerId, {
      name: 'নতুন নাম',
      phone: '01800000000',
    });

    expect(updated.name).toBe('নতুন নাম');
    expect(updated.balanceP).toBe(1_500);
    expect(await cachedBalance(customer.customerId)).toBe(1_500);
  });

  it('reports a missing customer', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      updateCustomer(fixture.context, '507f1f77bcf86cd799439011', {
        name: 'কেউ নেই',
      }),
    ).rejects.toThrow(/not found/i);
  });
});

describe('getReceivablesAging', () => {
  it('buckets the outstanding amounts', async () => {
    const fixture = await seedTestBusiness();

    await createCustomer(fixture.context, {
      name: 'ধারী গ্রাহক',
      openingBalanceP: 1_000,
    });

    const aging = await getReceivablesAging(fixture.context);

    expect(aging.rows).toHaveLength(1);
    expect(aging.rows[0].customerName).toBe('ধারী গ্রাহক');
    expect(aging.totalP).toBe(1_000);
    expect(aging.overdueP).toBe(0);
  });

  it('excludes a customer with no balance', async () => {
    const fixture = await seedTestBusiness();

    await createCustomer(fixture.context, { name: 'সাধারণ গ্রাহক' });

    const aging = await getReceivablesAging(fixture.context);

    expect(aging.rows).toHaveLength(0);
    expect(aging.totalP).toBe(0);
  });
});
