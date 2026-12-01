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
import { createPurchase, receivePurchase } from '@/modules/purchases/service';
import { recordSupplierPayment } from '@/modules/purchases/returns';
import {
  getPayablesAging,
  reconcilePayables,
} from '@/modules/suppliers/aging';
import {
  reconcileSupplierBalance,
  listLedgerEntries,
} from '@/modules/suppliers/ledger';
import { SupplierLedgerEntryModel } from '@/db/models/supplier-ledger-entry.model';

/**
 * Supplier ledger integrity and payables aging (plan §11.4, AC-1).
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

describe('supplier ledger integrity (AC-1)', () => {
  it('keeps the cached balance equal to the sum of the ledger entries', async () => {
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

    await recordSupplierPayment(fixture.context, {
      supplierId,
      amountP: 4_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      branchId: fixture.branchId,
    });

    const reconciliation = await reconcileSupplierBalance(
      fixture.context,
      supplierId,
    );

    expect(reconciliation.driftP).toBe(0);
    expect(reconciliation.cachedP).toBe(6_000);
    expect(reconciliation.computedP).toBe(6_000);
  });

  it('reports no drift across every supplier in the business', async () => {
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

    const drifts = await reconcilePayables(fixture.context);

    expect(drifts).toHaveLength(0);
  });
});

describe('supplier ledger entries', () => {
  it('records a CREDIT for the purchase and a DEBIT for the payment', async () => {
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

    await recordSupplierPayment(fixture.context, {
      supplierId,
      amountP: 4_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      branchId: fixture.branchId,
    });

    const entries = await listLedgerEntries(fixture.context, supplierId);

    expect(entries).toHaveLength(2);
    expect(entries[0].type).toBe('PURCHASE_CREDIT');
    expect(entries[0].direction).toBe('CREDIT');
    expect(entries[0].amountP).toBe(10_000);
    expect(entries[0].balanceAfterP).toBe(10_000);

    expect(entries[1].type).toBe('PURCHASE_PAYMENT');
    expect(entries[1].direction).toBe('DEBIT');
    expect(entries[1].amountP).toBe(4_000);
    expect(entries[1].balanceAfterP).toBe(6_000);
  });
});

describe('getPayablesAging', () => {
  it('reports the outstanding payable of each supplier', async () => {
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

    const aging = await getPayablesAging(fixture.context);

    expect(aging.rows).toHaveLength(1);
    expect(aging.rows[0].supplierId).toBe(supplierId);
    expect(aging.rows[0].outstandingP).toBe(10_000);
    expect(aging.totalP).toBe(10_000);
  });

  it('drops a supplier whose payable has been settled', async () => {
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

    await recordSupplierPayment(fixture.context, {
      supplierId,
      amountP: 10_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      branchId: fixture.branchId,
    });

    const aging = await getPayablesAging(fixture.context);

    expect(aging.rows).toHaveLength(0);
    expect(aging.totalP).toBe(0);
  });

  it('returns an empty result when there are no suppliers', async () => {
    const fixture = await seedTestBusiness();

    const aging = await getPayablesAging(fixture.context);

    expect(aging.rows).toHaveLength(0);
    expect(aging.totalP).toBe(0);
    expect(aging.overdueP).toBe(0);
  });
});

describe('business isolation', () => {
  it('does not see the payables of another business', async () => {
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

    const other = await seedTestBusiness();
    const aging = await getPayablesAging(other.context);

    expect(aging.rows).toHaveLength(0);
    expect(aging.totalP).toBe(0);

    const entries = await SupplierLedgerEntryModel.find({
      businessId: other.businessId as never,
    })
      .lean()
      .exec();
    expect(entries).toHaveLength(0);
  });
});
