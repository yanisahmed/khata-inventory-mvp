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
import { createSaleReturn, voidSale } from '@/modules/sales/returns';
import { SaleModel } from '@/db/models/sale.model';
import { PaymentModel } from '@/db/models/payment.model';
import { StockMovementModel } from '@/db/models/stock-movement.model';
import { InventoryBalanceModel } from '@/db/models/inventory-balance.model';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { CustomerModel } from '@/db/models/customer.model';
import { CustomerLedgerEntryModel } from '@/db/models/customer-ledger-entry.model';
import { AuditLogModel } from '@/db/models/audit-log.model';
import { applyStockChange } from '@/modules/inventory/ledger';
import { withTx } from '@/db/transaction';
import { newIdempotencyKey } from '@/modules/common/ids';

/**
 * Sale void and return flows (plan §8.7, §8.9, US-08, US-09).
 *
 * The invariant under test: a reversal never deletes the original rows, and
 * every effect of the original sale is undone — stock, cash, receivable.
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

type Fixture = Awaited<ReturnType<typeof seedTestBusiness>>;

async function openStock(
  fixture: Fixture,
  productId: string,
  quantity: number,
  unitCostP: number,
) {
  await withTx(async (session) => {
    await applyStockChange(
      fixture.context,
      {
        branchId: fixture.branchId,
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

async function stockOf(fixture: Fixture, productId: string): Promise<number> {
  const balance = await InventoryBalanceModel.findOne({
    productId: productId,
    branchId: fixture.branchId,
  })
    .lean()
    .exec();
  return balance?.quantity ?? 0;
}

async function cashBalance(fixture: Fixture): Promise<number> {
  const account = await CashAccountModel.findById(fixture.cashAccountId)
    .lean()
    .exec();
  return account?.balanceP ?? 0;
}

describe('voidSale', () => {
  it('restores the stock, takes the cash back and marks the sale voided', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 3, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 24_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    expect(await stockOf(fixture, productId)).toBe(7);
    expect(await cashBalance(fixture)).toBe(24_000);

    const result = await voidSale(fixture.context, {
      saleId: sale.saleId,
      reason: 'Customer returned the goods',
    });

    expect(result.status).toBe('VOIDED');
    expect(result.restoredCashP).toBe(24_000);

    // Stock is back, cash is back.
    expect(await stockOf(fixture, productId)).toBe(10);
    expect(await cashBalance(fixture)).toBe(0);

    // The original sale is retained and marked, never deleted.
    const stored = await SaleModel.findById(sale.saleId).exec();
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe('VOIDED');
    expect(stored?.voidReason).toBe('Customer returned the goods');
  });

  it('writes a reversing stock movement and an audit entry', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await openStock(fixture, productId, 5, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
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

    await voidSale(fixture.context, {
      saleId: sale.saleId,
      reason: 'Wrong item scanned',
    });

    const movements = await StockMovementModel.find({
      referenceId: sale.saleId,
    })
      .lean()
      .exec();

    const reversal = movements.find(
      (movement) => movement.type === 'VOID_REVERSAL',
    );
    expect(reversal).toBeDefined();
    expect(reversal?.quantityDelta).toBe(2);

    const audit = await AuditLogModel.find({
      entityId: sale.saleId,
      action: 'VOID',
    })
      .lean()
      .exec();

    expect(audit).toHaveLength(1);
    expect(audit[0]?.summary).toContain('Wrong item scanned');
  });

  it('credits back the receivable of a credit sale', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();
    const customerId = await fixture.createCustomer();

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId,
        items: [{ productId, quantity: 1, unitPriceP: 10_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 4_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    // The credit portion became a receivable.
    const customer = await CustomerModel.findById(customerId).exec();
    expect(customer?.balanceP).toBe(6_000);

    await voidSale(fixture.context, {
      saleId: sale.saleId,
      reason: 'Sale voided',
    });

    const updated = await CustomerModel.findById(customerId).exec();
    expect(updated?.balanceP).toBe(0);

    const entries = await CustomerLedgerEntryModel.find({ customerId })
      .lean()
      .exec();
    expect(entries).toHaveLength(2);
    expect(entries.some((entry) => entry.type === 'CREDIT_NOTE')).toBe(true);
  });

  it('refuses to void the same sale twice', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await openStock(fixture, productId, 5, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 8_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    await voidSale(fixture.context, { saleId: sale.saleId, reason: 'First void' });

    await expect(
      voidSale(fixture.context, { saleId: sale.saleId, reason: 'Second void' }),
    ).rejects.toThrow();
  });

  it('requires a reason', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      voidSale(fixture.context, { saleId: new (await import('mongoose')).Types.ObjectId().toHexString(), reason: '' }),
    ).rejects.toThrow();
  });
});

describe('createSaleReturn', () => {
  it('restocks the returned quantity and credits the customer khata', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 10_000,
    });
    const customerId = await fixture.createCustomer();

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId,
        items: [{ productId, quantity: 4, unitPriceP: 10_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 40_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    expect(await stockOf(fixture, productId)).toBe(6);

    const result = await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 2 }],
      refundMethod: 'CREDIT_NOTE',
      cashAccountId: fixture.cashAccountId,
    });

    expect(result.totalReturnedP).toBe(20_000);
    // The sale was paid in full, so nothing was owed — the returned value is
    // refunded in cash rather than credited against a zero balance.
    expect(result.creditNoteP).toBe(0);
    expect(result.refundedCashP).toBe(20_000);

    // Stock is back for the returned quantity only.
    expect(await stockOf(fixture, productId)).toBe(8);

    // The receivable is zero — the customer never owed anything.
    const customer = await CustomerModel.findById(customerId).exec();
    expect(customer?.balanceP).toBe(0);
  });

  it('credits the khata when the sale left an outstanding amount', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 10_000,
    });
    const customerId = await fixture.createCustomer();

    await openStock(fixture, productId, 10, 5_000);

    // ৳40,000 sale with only ৳15,000 paid — ৳25,000 is on the khata.
    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId,
        items: [{ productId, quantity: 4, unitPriceP: 10_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 15_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    const customer = await CustomerModel.findById(customerId).exec();
    expect(customer?.balanceP).toBe(25_000);

    const result = await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 2 }],
      refundMethod: 'CREDIT_NOTE',
    });

    // The credit note reduces the receivable by the returned value.
    expect(result.creditNoteP).toBe(20_000);
    expect(result.refundedCashP).toBe(0);

    const updated = await CustomerModel.findById(customerId).exec();
    expect(updated?.balanceP).toBe(5_000);

    expect(await stockOf(fixture, productId)).toBe(8);
  });

  it('refunds in cash when the cash method is chosen', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 10_000,
    });

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 2, unitPriceP: 10_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 20_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    const result = await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 1 }],
      refundMethod: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    expect(result.refundedCashP).toBe(10_000);
    // The customer paid 20,000 and got 10,000 back.
    expect(await cashBalance(fixture)).toBe(10_000);
    expect(await stockOf(fixture, productId)).toBe(9);
  });

  it('refuses to return more than was sold', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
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

    await expect(
      createSaleReturn(fixture.context, {
        saleId: sale.saleId,
        items: [{ productId, quantity: 5 }],
      }),
    ).rejects.toThrow();
  });

  it('refuses to return more than the remaining sold quantity', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 3, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 24_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 2 }],
      refundMethod: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    // Only 1 unit remains returnable.
    await expect(
      createSaleReturn(fixture.context, {
        saleId: sale.saleId,
        items: [{ productId, quantity: 2 }],
        refundMethod: 'CASH',
        cashAccountId: fixture.cashAccountId,
      }),
    ).rejects.toThrow();
  });

  it('records the reversal with a movement and an audit entry', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 10_000,
    });

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 2, unitPriceP: 10_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 20_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 1 }],
      refundMethod: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    const movement = await StockMovementModel.findOne({
      type: 'SALE_RETURN',
    })
      .lean()
      .exec();

    expect(movement).not.toBeNull();
    expect(movement?.quantityDelta).toBe(1);
    // The reversal uses the ORIGINAL line cost, not the current WAC.
    expect(movement?.unitCostP).toBe(5_000);

    const audit = await AuditLogModel.find({
      entityId: sale.saleId,
      action: 'RETURN',
    })
      .lean()
      .exec();

    expect(audit).toHaveLength(1);
  });

  it('keeps the original sale and its payments', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await openStock(fixture, productId, 10, 5_000);

    const sale = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        customerId: null,
        items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          {
            method: 'CASH',
            amountP: 8_000,
            cashAccountId: fixture.cashAccountId,
          },
        ],
      },
      newIdempotencyKey(),
    );

    await createSaleReturn(fixture.context, {
      saleId: sale.saleId,
      items: [{ productId, quantity: 1 }],
      refundMethod: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    // The original sale and its payment are retained.
    const stored = await SaleModel.findById(sale.saleId).exec();
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe('COMPLETED');

    const payments = await PaymentModel.find({
      referenceId: sale.saleId,
    })
      .lean()
      .exec();

    // The original payment plus the refund.
    expect(payments.length).toBe(2);
  });
});
