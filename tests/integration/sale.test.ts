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
import { createSale } from '@/modules/sales/service';
import { SaleModel } from '@/db/models/sale.model';
import { PaymentModel } from '@/db/models/payment.model';
import { StockMovementModel } from '@/db/models/stock-movement.model';
import { InventoryBalanceModel } from '@/db/models/inventory-balance.model';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { CustomerModel } from '@/db/models/customer.model';
import { CustomerLedgerEntryModel } from '@/db/models/customer-ledger-entry.model';
import { applyStockChange } from '@/modules/inventory/ledger';
import { withTx } from '@/db/transaction';
import { newIdempotencyKey } from '@/modules/common/ids';

beforeAll(async () => {
  await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase();
});

afterEach(async () => {
  await clearTestDatabase();
});

/** Give a product an opening stock balance. */
async function openStock(
  context: Awaited<ReturnType<typeof seedTestBusiness>>['context'],
  branchId: string,
  productId: string,
  quantity: number,
  unitCostP: number,
) {
  await withTx(async (session) => {
    await applyStockChange(
      context,
      {
        branchId,
        productId,
        quantityDelta: quantity,
        unitCostP,
        type: 'OPENING',
        referenceType: 'OPENING',
        note: 'Opening stock',
      },
      session,
    );
  });
}

describe('createSale — cash sale', () => {
  it('creates a sale, decrements stock, records a payment and raises cash', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(
      fixture.context,
      fixture.branchId,
      productId,
      10,
      5_000,
    );

    const result = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 16_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    expect(result.replayed).toBe(false);
    expect(result.totalP).toBe(16_000);
    expect(result.dueP).toBe(0);
    expect(result.paidP).toBe(16_000);

    // Stock decremented.
    const balance = await InventoryBalanceModel.findOne({
      productId: new (await import('mongoose')).Types.ObjectId(productId),
    }).lean();
    expect(balance?.quantity).toBe(8);

    // One movement recorded.
    const movements = await StockMovementModel.find({
      type: 'SALE_OUT',
    }).lean();
    expect(movements).toHaveLength(1);
    expect(movements[0].quantityDelta).toBe(-2);
    expect(movements[0].quantityBefore).toBe(10);
    expect(movements[0].quantityAfter).toBe(8);

    // Cash account increased.
    const account = await CashAccountModel.findById(
      fixture.cashAccountId,
    ).lean();
    expect(account?.balanceP).toBe(16_000);

    // Payment recorded.
    const payments = await PaymentModel.find({}).lean();
    expect(payments).toHaveLength(1);
    expect(payments[0].amountP).toBe(16_000);
    expect(payments[0].direction).toBe('IN');
  });

  it('records COGS from the cost snapshot', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 16_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    const sale = await SaleModel.findOne({}).lean();
    expect(sale?.costTotalP).toBe(10_000); // 2 × 50.00
    expect(sale?.items[0].unitCostP).toBe(5_000);
  });
});

describe('createSale — idempotency (US-14, AC-3)', () => {
  it('returns the original sale when the same key is replayed', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const key = newIdempotencyKey();
    const input = {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
      taxRateBps: 0,
      payments: [
        {
          method: 'CASH' as const,
          amountP: 16_000,
          cashAccountId: fixture.cashAccountId,
        },
      ],
    };

    const first = await createSale(fixture.context, input, key);
    const second = await createSale(fixture.context, input, key);
    const third = await createSale(fixture.context, input, key);

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(third.replayed).toBe(true);
    expect(second.saleId).toBe(first.saleId);

    // Exactly one sale, one movement, one payment.
    expect(await SaleModel.countDocuments({})).toBe(1);
    expect(await StockMovementModel.countDocuments({ type: 'SALE_OUT' })).toBe(1);
    expect(await PaymentModel.countDocuments({})).toBe(1);

    // Stock decremented only once.
    const balance = await InventoryBalanceModel.findOne({}).lean();
    expect(balance?.quantity).toBe(8);

    // Cash raised only once.
    const account = await CashAccountModel.findById(fixture.cashAccountId).lean();
    expect(account?.balanceP).toBe(16_000);
  });

  it('creates two sales for two different keys with the same cart', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const input = {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
      taxRateBps: 0,
      payments: [
        {
          method: 'CASH' as const,
          amountP: 8_000,
          cashAccountId: fixture.cashAccountId,
        },
      ],
    };

    await createSale(fixture.context, input, newIdempotencyKey());
    await createSale(fixture.context, input, newIdempotencyKey());

    expect(await SaleModel.countDocuments({})).toBe(2);
    const balance = await InventoryBalanceModel.findOne({}).lean();
    expect(balance?.quantity).toBe(8);
  });
});

describe('createSale — concurrency guard (US-15, AC-4)', () => {
  it('never oversells when concurrent checkouts race for the last units', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 5, 5_000);

    const input = {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 3, unitPriceP: 8_000, discountP: 0 }],
      taxRateBps: 0,
      payments: [
        {
          method: 'CASH' as const,
          amountP: 24_000,
          cashAccountId: fixture.cashAccountId,
        },
      ],
    };

    const results = await Promise.allSettled([
      createSale(fixture.context, input, newIdempotencyKey()),
      createSale(fixture.context, input, newIdempotencyKey()),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Exactly one succeeds — the other finds insufficient stock.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      (rejected[0] as PromiseRejectedResult).reason.message,
    ).toMatch(/available|stock/i);

    // Stock never goes negative.
    const balance = await InventoryBalanceModel.findOne({}).lean();
    expect(balance!.quantity).toBe(2);
    expect(balance!.quantity).toBeGreaterThanOrEqual(0);

    expect(await SaleModel.countDocuments({})).toBe(1);
  });

  it('lets ten concurrent checkouts sell exactly five units', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 5, 5_000);

    const input = {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
      taxRateBps: 0,
      payments: [
        {
          method: 'CASH' as const,
          amountP: 8_000,
          cashAccountId: fixture.cashAccountId,
        },
      ],
    };

    await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        createSale(fixture.context, input, newIdempotencyKey()),
      ),
    );

    const balance = await InventoryBalanceModel.findOne({}).lean();
    expect(balance!.quantity).toBe(0);
    expect(await SaleModel.countDocuments({})).toBe(5);
  });
});

describe('createSale — credit sale (US-02, US-03)', () => {
  it('records a receivable and does not raise cash for the credit portion', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    const customerId = await fixture.createCustomer();

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const result = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId,
        items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 5_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    expect(result.totalP).toBe(16_000);
    expect(result.paidP).toBe(5_000);
    expect(result.dueP).toBe(11_000);

    // Only the down payment reached the cash account.
    const account = await CashAccountModel.findById(fixture.cashAccountId).lean();
    expect(account?.balanceP).toBe(5_000);

    // One customer ledger entry for the credit portion.
    const entries = await CustomerLedgerEntryModel.find({}).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('SALE_CREDIT');
    expect(entries[0].direction).toBe('DEBIT');
    expect(entries[0].amountP).toBe(11_000);
    expect(entries[0].balanceAfterP).toBe(11_000);

    // The customer balance matches the ledger.
    const customer = await CustomerModel.findById(customerId).lean();
    expect(customer?.balanceP).toBe(11_000);
  });

  it('rejects a credit sale without a customer', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await expect(
      createSale(
        fixture.context,
        {
          branchId: fixture.branchId,
          items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
          taxRateBps: 0,
          payments: [
            {
              method: 'CASH',
              amountP: 1_000,
              cashAccountId: fixture.cashAccountId,
            },
          ],
        },
        newIdempotencyKey(),
      ),
    ).rejects.toThrow(/customer/i);

    // Nothing was written.
    expect(await SaleModel.countDocuments({})).toBe(0);
    expect(await PaymentModel.countDocuments({})).toBe(0);
  });
});

describe('createSale — split payment (US-01, M9)', () => {
  it('splits one sale across three payment methods', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 1, unitPriceP: 30_000, discountP: 0 }],
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 10_000,
            cashAccountId: fixture.cashAccountId,
          },
          {
            method: 'MFS',
            provider: 'BKASH',
            amountP: 10_000,
            cashAccountId: fixture.cashAccountId,
          },
          {
            method: 'BANK',
            amountP: 10_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    const payments = await PaymentModel.find({}).lean();
    expect(payments).toHaveLength(3);
    expect(
      payments.reduce((sum, payment) => sum + payment.amountP, 0),
    ).toBe(30_000);

    const sale = await SaleModel.findOne({}).lean();
    expect(sale?.totals.totalP).toBe(30_000);
    expect(sale?.paidP).toBe(30_000);
    expect(sale?.dueP).toBe(0);
  });
});

describe('createSale — business isolation (US-16)', () => {
  it('does not let one business read or sell another business stock', async () => {
    const businessA = await seedTestBusiness();
    const businessB = await seedTestBusiness();

    const productA = await businessA.createProduct();
    await openStock(
      businessA.context,
      businessA.branchId,
      productA,
      10,
      5_000,
    );

    // Business B tries to sell Business A's product.
    await expect(
      createSale(
        businessB.context,
        {
          branchId: businessA.branchId,
          items: [{ productId: productA, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
          taxRateBps: 0,
          payments: [
            {
              method: 'CASH',
              amountP: 8_000,
              cashAccountId: businessB.cashAccountId,
            },
          ],
        },
        newIdempotencyKey(),
      ),
    ).rejects.toThrow();

    expect(await SaleModel.countDocuments({})).toBe(0);
  });
});
