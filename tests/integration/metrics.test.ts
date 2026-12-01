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
import { createExpense } from '@/modules/expenses/service';
import { createPurchase, receivePurchase } from '@/modules/purchases/service';
import { getDashboardMetrics } from '@/modules/reports/metrics';
import { applyStockChange } from '@/modules/inventory/ledger';
import { withTx } from '@/db/transaction';
import { newIdempotencyKey } from '@/modules/common/ids';

/**
 * Dashboard metrics (plan §11.5, US-19, M21).
 *
 * The four money figures are deliberately distinct: revenue counts credit
 * sales, cash received only counts the money that actually arrived, gross
 * profit subtracts the cost snapshot, and net profit subtracts the expenses.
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

describe('dashboard metrics (US-19)', () => {
  it('separates revenue, cash received and gross profit on a cash sale', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(fixture.context, {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
      billDiscountP: 0,
      taxRateBps: 0,
      payments: [
        { method: 'CASH', amountP: 16_000, cashAccountId: fixture.cashAccountId },
      ],
    }, newIdempotencyKey());

    const metrics = await getDashboardMetrics(fixture.context);

    // Revenue counts the sale.
    expect(metrics.revenueP).toBe(16_000);
    // The cash arrived, so cash received matches.
    expect(metrics.todayCashReceivedP).toBe(16_000);
    // Gross profit is revenue minus the cost snapshot (2 × 5,000).
    expect(metrics.grossProfitP).toBe(6_000);
    // No expenses, so net profit equals gross profit.
    expect(metrics.netProfitP).toBe(6_000);
  });

  it('counts a credit sale in revenue but not in cash received', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });
    const customerId = await fixture.createCustomer();

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(fixture.context, {
      branchId: fixture.branchId,
      customerId,
      items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
      billDiscountP: 0,
      taxRateBps: 0,
      payments: [
        { method: 'CASH', amountP: 5_000, cashAccountId: fixture.cashAccountId },
      ],
    }, newIdempotencyKey());

    const metrics = await getDashboardMetrics(fixture.context);

    // The whole sale is revenue.
    expect(metrics.revenueP).toBe(16_000);
    // Only the down payment is cash.
    expect(metrics.todayCashReceivedP).toBe(5_000);
    // The unpaid half is a receivable.
    expect(metrics.receivablesP).toBe(11_000);
    // Gross profit is unaffected by how the customer paid.
    expect(metrics.grossProfitP).toBe(6_000);
  });

  it('subtracts operating expenses from the estimated net profit only', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(fixture.context, {
      branchId: fixture.branchId,
      items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
      billDiscountP: 0,
      taxRateBps: 0,
      payments: [
        { method: 'CASH', amountP: 16_000, cashAccountId: fixture.cashAccountId },
      ],
    }, newIdempotencyKey());

    await createExpense(fixture.context, {
      branchId: fixture.branchId,
      category: 'RENT',
      classification: 'OPERATING',
      amountP: 2_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
    });

    const metrics = await getDashboardMetrics(fixture.context);

    // Gross profit is untouched by the expense.
    expect(metrics.grossProfitP).toBe(6_000);
    // Net profit drops by the expense.
    expect(metrics.netProfitP).toBe(4_000);
  });

  it('reports the cash on hand separately from revenue', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    await createSale(fixture.context, {
      branchId: fixture.branchId,
      customerId: await fixture.createCustomer(),
      items: [{ productId, quantity: 2, unitPriceP: 8_000, discountP: 0 }],
      billDiscountP: 0,
      taxRateBps: 0,
      payments: [
        { method: 'CASH', amountP: 5_000, cashAccountId: fixture.cashAccountId },
      ],
    }, newIdempotencyKey());

    const metrics = await getDashboardMetrics(fixture.context);

    // Revenue is 16,000 but only 5,000 is in the drawer.
    expect(metrics.revenueP).toBe(16_000);
    expect(metrics.cashOnHandP).toBe(5_000);
    expect(metrics.cashOnHandP).not.toBe(metrics.revenueP);
  });

  it('reports the inventory value from the weighted average cost', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct({
      costPriceP: 5_000,
      sellingPriceP: 8_000,
    });

    await openStock(fixture.context, fixture.branchId, productId, 10, 5_000);

    const metrics = await getDashboardMetrics(fixture.context);

    // 10 units at 5,000 poisha each.
    expect(metrics.inventoryValueP).toBe(50_000);
  });

  it('counts the purchases received today', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 10, unitCostP: 1_000 }],
    });

    await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 10 }],
    });

    const metrics = await getDashboardMetrics(fixture.context);

    expect(metrics.todayPurchasesP).toBe(10_000);
    expect(metrics.payablesP).toBe(10_000);
  });

  it('returns zeroes for an empty business', async () => {
    const fixture = await seedTestBusiness();

    const metrics = await getDashboardMetrics(fixture.context);

    expect(metrics.revenueP).toBe(0);
    expect(metrics.todaySalesP).toBe(0);
    expect(metrics.grossProfitP).toBe(0);
    expect(metrics.netProfitP).toBe(0);
    expect(metrics.receivablesP).toBe(0);
    expect(metrics.payablesP).toBe(0);
    expect(metrics.lowStockCount).toBe(0);
  });
});
