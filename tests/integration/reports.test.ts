import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';
import { Types } from 'mongoose';
import {
  clearTestDatabase,
  seedTestBusiness,
  startTestDatabase,
  stopTestDatabase,
} from './harness';
import { createSale } from '@/modules/sales/service';
import {
  getInventoryValuation,
  getReports,
  getSalesByProduct,
  getSalesSummary,
} from '@/modules/reports/service';
import { applyStockChange } from '@/modules/inventory/ledger';
import { withTx } from '@/db/transaction';
import { newIdempotencyKey } from '@/modules/common/ids';
import { toBusinessDay } from '@/modules/common/dates';
import { ProductModel } from '@/db/models/product.model';
import { CategoryModel } from '@/db/models/category.model';

/**
 * Reports (plan §11.5).
 *
 * A report and the dashboard must never disagree, so these tests check the
 * report figures against the same sale that drives the dashboard.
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

/** Today's business-local day string. */
function today(): string {
  return toBusinessDay(new Date());
}

describe('getSalesSummary', () => {
  it('separates revenue, gross profit and net profit', async () => {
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
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          { method: 'CASH', amountP: 16_000, cashAccountId: fixture.cashAccountId },
        ],
      },
      newIdempotencyKey(),
    );

    const summary = await getSalesSummary(fixture.context, {
      from: today(),
      to: today(),
    });

    expect(summary.revenueP).toBe(16_000);
    expect(summary.grossProfitP).toBe(6_000);
    expect(summary.netProfitP).toBe(6_000);
    expect(summary.expenseP).toBe(0);
  });

  it('reports nothing for a day with no sales', async () => {
    const fixture = await seedTestBusiness();

    const summary = await getSalesSummary(fixture.context, {
      from: '2020-01-01',
      to: '2020-01-01',
    });

    expect(summary.revenueP).toBe(0);
    expect(summary.grossProfitP).toBe(0);
  });
});

describe('getSalesByProduct', () => {
  it('groups the revenue and profit by product', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      name: 'চাল ৫ কেজি',
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          { method: 'CASH', amountP: 16_000, cashAccountId: fixture.cashAccountId },
        ],
      },
      newIdempotencyKey(),
    );

    const rows = await getSalesByProduct(fixture.context, {
      from: today(),
      to: today(),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('চাল ৫ কেজি');
    expect(rows[0].quantity).toBe(2);
    expect(rows[0].revenueP).toBe(16_000);
    expect(rows[0].profitP).toBe(6_000);
  });

  it('excludes a voided sale', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const { voidSale } = await import('@/modules/sales/returns');

    const created = await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          { method: 'CASH', amountP: 8_000, cashAccountId: fixture.cashAccountId },
        ],
      },
      newIdempotencyKey(),
    );

    await voidSale(fixture.context, {
      saleId: created.saleId,
      reason: 'Test void',
    });

    const rows = await getSalesByProduct(fixture.context, {
      from: today(),
      to: today(),
    });

    expect(rows).toHaveLength(0);
  });
});

describe('getInventoryValuation', () => {
  it('values the stock at the weighted average cost', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({ costPriceP: 5_000 });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const { rows, totalP } = await getInventoryValuation(fixture.context);

    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(10);
    expect(rows[0].wacP).toBe(5_000);
    expect(rows[0].valueP).toBe(50_000);
    expect(totalP).toBe(50_000);
  });

  it('is empty when there is no stock', async () => {
    const fixture = await seedTestBusiness();

    const { rows, totalP } = await getInventoryValuation(fixture.context);

    expect(rows).toHaveLength(0);
    expect(totalP).toBe(0);
  });
});

describe('getReports', () => {
  it('loads every report in one pass', async () => {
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
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          { method: 'CASH', amountP: 16_000, cashAccountId: fixture.cashAccountId },
        ],
      },
      newIdempotencyKey(),
    );

    const reports = await getReports(fixture.context, {
      from: today(),
      to: today(),
    });

    expect(reports.sales.revenueP).toBe(16_000);
    expect(reports.byProduct).toHaveLength(1);
    // 10 opened minus the 2 sold leaves 8 units at a 5,000 unit cost.
    expect(reports.inventoryValueP).toBe(40_000);
    expect(reports.receivables.totalP).toBe(0);
    expect(reports.payables.totalP).toBe(0);
  });

  it('groups the sales by the product category', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      name: 'Sample Name',
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    const category = await CategoryModel.create({
      name: 'Grocery',
      businessId: fixture.businessId,
      createdBy: fixture.userId,
      deletedAt: null,
    });

    await ProductModel.updateOne(
      { _id: new Types.ObjectId(productId) },
      { $set: { categoryId: category._id } },
    );

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(
      fixture.context,
      {
        branchId: fixture.branchId,
        items: [{ productId, quantity: 1, unitPriceP: 8_000, discountP: 0 }],
        billDiscountP: 0,
        taxRateBps: 0,
        payments: [
          { method: 'CASH', amountP: 8_000, cashAccountId: fixture.cashAccountId },
        ],
      },
      newIdempotencyKey(),
    );

    const reports = await getReports(fixture.context, {
      from: today(),
      to: today(),
    });

    expect(reports.byCategory).toHaveLength(1);
    expect(reports.byCategory[0].categoryName).toBe('Grocery');
    expect(reports.byCategory[0].revenueP).toBe(8_000);
    expect(reports.byCategory[0].profitP).toBe(3_000);
  });
});
