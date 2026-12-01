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
import {
  recordPurchaseReturn,
  recordSupplierPayment,
} from '@/modules/purchases/returns';
import { createSupplier } from '@/modules/suppliers/service';
import { PurchaseModel } from '@/db/models/purchase.model';
import { StockMovementModel } from '@/db/models/stock-movement.model';
import { InventoryBalanceModel } from '@/db/models/inventory-balance.model';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { SupplierModel } from '@/db/models/supplier.model';
import { SupplierLedgerEntryModel } from '@/db/models/supplier-ledger-entry.model';
import { PaymentModel } from '@/db/models/payment.model';
import { applyStockChange } from '@/modules/inventory/ledger';
import { withTx } from '@/db/transaction';

/**
 * Purchase, supplier ledger and purchase-return behaviour
 * (plan §8.5, §8.6, §11.2, §11.4, US-06, US-10, M16, M17, M18).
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

/** The cash account balance of the fixture's cash account. */
async function cashBalance(cashAccountId: string): Promise<number> {
  const account = await CashAccountModel.findById(cashAccountId).lean().exec();
  return account?.balanceP ?? 0;
}

describe('createPurchase', () => {
  it('creates a draft order without touching stock', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    const result = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 100, unitCostP: 5_000 }],
    });

    expect(result.status).toBe('DRAFT');
    expect(result.purchaseOrderNumber).toMatch(/^PO-\d{6}$/);
    expect(result.totalP).toBe(500_000);

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity ?? 0).toBe(0);

    const movements = await StockMovementModel.find({}).lean().exec();
    expect(movements).toHaveLength(0);
  });

  it('rejects an order for an unknown supplier', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await expect(
      createPurchase(fixture.context, {
        branchId: fixture.branchId,
        supplierId: '507f1f77bcf86cd799439011',
        items: [{ productId, quantity: 10, unitCostP: 5_000 }],
      }),
    ).rejects.toThrow();
  });
});

describe('receivePurchase — partial receipt (US-06)', () => {
  it('adds only the received quantity to stock and to the payable', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 100, unitCostP: 5_000 }],
    });

    const result = await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 40 }],
    });

    expect(result.status).toBe('PARTIAL');
    expect(result.receivedTotalP).toBe(200_000);
    expect(result.dueP).toBe(200_000);

    // Stock grew by exactly 40.
    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity).toBe(40);

    // The payable grew by exactly 40 × cost.
    const supplier = await SupplierModel.findById(supplierId).lean().exec();
    expect(supplier?.balanceP).toBe(200_000);

    const entries = await SupplierLedgerEntryModel.find({
      supplierId: supplierId as never,
    })
      .lean()
      .exec();
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('PURCHASE_CREDIT');
    expect(entries[0].direction).toBe('CREDIT');
    expect(entries[0].amountP).toBe(200_000);
  });

  it('completes the order when the last unit is received', async () => {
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
      lines: [{ productId, quantity: 4 }],
    });

    const second = await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 6 }],
    });

    expect(second.status).toBe('RECEIVED');

    const stored = await PurchaseModel.findById(purchase.purchaseId)
      .lean()
      .exec();
    expect(stored?.status).toBe('RECEIVED');
    expect(stored?.items[0].quantityReceived).toBe(10);

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity).toBe(10);
  });

  it('rejects receiving more than was ordered', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 10, unitCostP: 1_000 }],
    });

    await expect(
      receivePurchase(fixture.context, {
        purchaseId: purchase.purchaseId,
        lines: [{ productId, quantity: 11 }],
      }),
    ).rejects.toThrow();

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity ?? 0).toBe(0);
  });

  it('rejects a second receipt beyond the ordered quantity', async () => {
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
      lines: [{ productId, quantity: 8 }],
    });

    await expect(
      receivePurchase(fixture.context, {
        purchaseId: purchase.purchaseId,
        lines: [{ productId, quantity: 5 }],
      }),
    ).rejects.toThrow();
  });
});

describe('receivePurchase — weighted average cost (plan §11.2)', () => {
  it('recomputes the WAC from the old and new stock', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    // 10 units already on hand at 100 poisha each.
    await openStock(fixture.context, fixture.branchId, productId, 10, 100);

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 10, unitCostP: 200 }],
    });

    await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 10 }],
    });

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();

    // (10 × 100 + 10 × 200) / 20 = 150
    expect(balance?.quantity).toBe(20);
    expect(balance?.wacP).toBe(150);
  });

  it('records a PURCHASE_IN movement with the before and after quantity', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    await openStock(fixture.context, fixture.branchId, productId, 5, 100);

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 10, unitCostP: 100 }],
    });

    await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 10 }],
    });

    const movements = await StockMovementModel.find({
      type: 'PURCHASE_IN',
    })
      .lean()
      .exec();

    expect(movements).toHaveLength(1);
    expect(movements[0].quantityDelta).toBe(10);
    expect(movements[0].quantityBefore).toBe(5);
    expect(movements[0].quantityAfter).toBe(15);
    expect(movements[0].referenceType).toBe('PURCHASE');
  });
});

describe('receivePurchase — payment at receipt time', () => {
  it('reduces the payable and takes the money out of the cash account', async () => {
    const fixture = await seedTestBusiness();
    const supplierId = await fixture.createSupplier();
    const productId = await fixture.createProduct();

    const before = await cashBalance(fixture.cashAccountId);

    const purchase = await createPurchase(fixture.context, {
      branchId: fixture.branchId,
      supplierId,
      items: [{ productId, quantity: 10, unitCostP: 1_000 }],
    });

    const result = await receivePurchase(fixture.context, {
      purchaseId: purchase.purchaseId,
      lines: [{ productId, quantity: 10 }],
      payment: {
        method: 'CASH',
        amountP: 4_000,
        cashAccountId: fixture.cashAccountId,
      },
    });

    expect(result.paidP).toBe(4_000);
    expect(result.dueP).toBe(6_000);

    const supplier = await SupplierModel.findById(supplierId).lean().exec();
    expect(supplier?.balanceP).toBe(6_000);

    expect(await cashBalance(fixture.cashAccountId)).toBe(before - 4_000);

    const payments = await PaymentModel.find({
      entityType: 'SUPPLIER',
    })
      .lean()
      .exec();
    expect(payments).toHaveLength(1);
    expect(payments[0].direction).toBe('OUT');
    expect(payments[0].amountP).toBe(4_000);
  });
});

describe('recordSupplierPayment (US-10)', () => {
  it('reduces the payable and the cash balance', async () => {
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

    const before = await cashBalance(fixture.cashAccountId);

    const result = await recordSupplierPayment(fixture.context, {
      supplierId,
      amountP: 6_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      branchId: fixture.branchId,
    });

    expect(result.payableSettledP).toBe(6_000);
    expect(result.advanceP).toBe(0);
    expect(result.balanceAfterP).toBe(4_000);

    const supplier = await SupplierModel.findById(supplierId).lean().exec();
    expect(supplier?.balanceP).toBe(4_000);

    expect(await cashBalance(fixture.cashAccountId)).toBe(before - 6_000);
  });

  it('records an overpayment as an advance rather than a negative payable', async () => {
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

    const result = await recordSupplierPayment(fixture.context, {
      supplierId,
      amountP: 15_000,
      method: 'CASH',
      cashAccountId: fixture.cashAccountId,
      branchId: fixture.branchId,
    });

    expect(result.payableSettledP).toBe(10_000);
    expect(result.advanceP).toBe(5_000);
    // A negative balance is an advance the business can reclaim.
    expect(result.balanceAfterP).toBe(-5_000);
  });
});

describe('recordPurchaseReturn (US-08 mirror, M17)', () => {
  it('removes the stock and reduces the payable', async () => {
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

    const result = await recordPurchaseReturn(fixture.context, {
      purchaseId: purchase.purchaseId,
      items: [{ productId, quantity: 3 }],
      reason: 'Damaged goods rejected by the supplier',
    });

    expect(result.totalReturnedP).toBe(3_000);
    expect(result.payableReductionP).toBe(3_000);

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity).toBe(7);

    const supplier = await SupplierModel.findById(supplierId).lean().exec();
    expect(supplier?.balanceP).toBe(7_000);

    const movements = await StockMovementModel.find({
      type: 'PURCHASE_RETURN',
    })
      .lean()
      .exec();
    expect(movements).toHaveLength(1);
    expect(movements[0].quantityDelta).toBe(-3);
  });

  it('rejects returning more than was received', async () => {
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

    await expect(
      recordPurchaseReturn(fixture.context, {
        purchaseId: purchase.purchaseId,
        items: [{ productId, quantity: 11 }],
        reason: 'Too many goods to return',
      }),
    ).rejects.toThrow();

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity).toBe(10);
  });

  it('requires a reason', async () => {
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

    await expect(
      recordPurchaseReturn(fixture.context, {
        purchaseId: purchase.purchaseId,
        items: [{ productId, quantity: 1 }],
        reason: '',
      }),
    ).rejects.toThrow();
  });
});

describe('createSupplier', () => {
  it('records the opening balance in the ledger so it reconciles', async () => {
    const fixture = await seedTestBusiness();

    const supplier = await createSupplier(fixture.context, {
      name: 'ঢাকা ডিস্ট্রিবিউটর',
      openingBalanceP: 5_000,
    });

    expect(supplier.balanceP).toBe(5_000);

    const entries = await SupplierLedgerEntryModel.find({
      supplierId: supplier.supplierId as never,
    })
      .lean()
      .exec();

    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('OPENING');
    expect(entries[0].direction).toBe('CREDIT');
  });

  it('leaves the ledger empty when there is no opening balance', async () => {
    const fixture = await seedTestBusiness();

    const supplier = await createSupplier(fixture.context, { name: 'No Balance' });

    expect(supplier.balanceP).toBe(0);

    const entries = await SupplierLedgerEntryModel.find({
      supplierId: supplier.supplierId as never,
    })
      .lean()
      .exec();
    expect(entries).toHaveLength(0);
  });
});
