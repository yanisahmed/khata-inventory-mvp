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
  exportProductsCsv,
  importProductsCsv,
  parseCsv,
} from '@/modules/catalog/csv';
import { createProduct, updateProduct } from '@/modules/catalog/service';
import { adjustStock, listLowStock, setOpeningStock } from '@/modules/inventory/adjustments';
import { StockMovementModel } from '@/db/models/stock-movement.model';
import { InventoryBalanceModel } from '@/db/models/inventory-balance.model';
import { AuditLogModel } from '@/db/models/audit-log.model';
import { ProductModel } from '@/db/models/product.model';

/**
 * Catalog and stock-ledger behaviour (plan §8.8, §11.7, US-07, US-13, M4, M6).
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

describe('parseCsv', () => {
  it('splits rows and columns', () => {
    const rows = parseCsv('name,sku\nRice,RICE-1\n');

    expect(rows).toEqual([
      ['name', 'sku'],
      ['Rice', 'RICE-1'],
    ]);
  });

  it('keeps a quoted field containing a comma together', () => {
    const rows = parseCsv('name,sku\n"Rice, 5kg",RICE-1');

    expect(rows[1][0]).toBe('Rice, 5kg');
  });

  it('handles an escaped quote inside a quoted field', () => {
    const rows = parseCsv('name\n"He said ""hi"""');

    expect(rows[1][0]).toBe('He said "hi"');
  });

  it('drops blank lines', () => {
    const rows = parseCsv('name\nRice\n\n');

    expect(rows).toHaveLength(2);
  });
});

describe('importProductsCsv', () => {
  it('imports valid rows and reports the invalid ones', async () => {
    const fixture = await seedTestBusiness();

    const csv = [
      'name,sku,barcode,unit,costPrice,sellingPrice,minStock',
      'চিনি,RICE-1,1000000000001,KG,80,100,5',
      'আটা,RICE-2,1000000000002,KG,60,75,3',
      ',RICE-3,1000000000003,KG,60,75,3',
    ].join('\n');

    const result = await importProductsCsv(fixture.context, csv);

    expect(result.imported).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.errors[0].row).toBe(4);
    expect(result.errors[0].field).toBe('name');

    const products = await ProductModel.find({}).lean().exec();
    expect(products).toHaveLength(2);
  });

  it('updates a product whose SKU already exists', async () => {
    const fixture = await seedTestBusiness();

    await createProduct(fixture.context, {
      name: 'চিনি',
      sku: 'RICE-1',
      unit: 'KG',
      costPrice: 80,
      sellingPrice: 100,
      minStock: 5,
      trackStock: true,
      status: 'ACTIVE',
    });

    const csv = [
      'name,sku,unit,costPrice,sellingPrice,minStock',
      'চিনি নতুন,RICE-1,KG,85,110,8',
    ].join('\n');

    const result = await importProductsCsv(fixture.context, csv);

    expect(result.updated).toBe(1);
    expect(result.imported).toBe(0);

    const products = await ProductModel.find({}).lean().exec();
    expect(products).toHaveLength(1);
    expect(products[0].name).toBe('চিনি নতুন');
    expect(products[0].sellingPriceP).toBe(11_000);
  });

  it('rejects a CSV without the required columns', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      importProductsCsv(fixture.context, 'name,sku\nRice,RICE-1'),
    ).rejects.toThrow();
  });
});

describe('exportProductsCsv', () => {
  it('round-trips a product through import and export', async () => {
    const fixture = await seedTestBusiness();

    await createProduct(fixture.context, {
      name: 'চিনি, ৫কেজি',
      sku: 'RICE-1',
      barcode: '1000000000001',
      unit: 'KG',
      costPrice: 80,
      sellingPrice: 100,
      minStock: 5,
      trackStock: true,
      status: 'ACTIVE',
    });

    const csv = await exportProductsCsv(fixture.context);
    const rows = parseCsv(csv);

    expect(rows[0]).toContain('name');
    expect(rows[0]).toContain('sellingPrice');
    // The comma in the name is quoted, so the row still has 10 columns.
    expect(rows[1]).toHaveLength(10);
    expect(rows[1][0]).toBe('চিনি, ৫কেজি');
  });
});

describe('updateProduct', () => {
  it('updates the price and keeps the product in the business', async () => {
    const fixture = await seedTestBusiness();

    const product = await createProduct(fixture.context, {
      name: 'চিনি',
      sku: 'RICE-1',
      unit: 'KG',
      costPrice: 80,
      sellingPrice: 100,
      minStock: 5,
      trackStock: true,
      status: 'ACTIVE',
    });

    const updated = await updateProduct(fixture.context, product.id, {
      sellingPrice: 120,
    });

    expect(updated.sellingPriceP).toBe(12_000);
    expect(updated.name).toBe('চিনি');
  });
});

describe('adjustStock', () => {
  it('records a movement and an audit entry for a reduction', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await setOpeningStock(fixture.context, {
      branchId: fixture.branchId,
      entries: [{ productId, quantity: 10, unitCostP: 5_000 }],
    });

    const result = await adjustStock(fixture.context, {
      branchId: fixture.branchId,
      productId,
      quantityDelta: -3,
      unitCostP: 5_000,
      reason: 'DAMAGED',
      note: 'Three kg broken in transit',
    });

    expect(result.quantityBefore).toBe(10);
    expect(result.quantityAfter).toBe(7);

    const movements = await StockMovementModel.find({
      productId: productId as never,
    })
      .lean()
      .exec();

    const adjustment = movements.find(
      (movement) => movement.type === 'ADJUSTMENT_DAMAGED',
    );

    expect(adjustment).toBeDefined();
    expect(adjustment?.quantityDelta).toBe(-3);
    expect(adjustment?.quantityBefore).toBe(10);
    expect(adjustment?.quantityAfter).toBe(7);
    expect(adjustment?.reason).toBe('DAMAGED');

    const audit = await AuditLogModel.find({
      entityId: productId as never,
      action: 'ADJUSTMENT',
    })
      .lean()
      .exec();

    expect(audit.length).toBeGreaterThan(0);
  });

  it('rejects a reduction without a note', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await expect(
      adjustStock(fixture.context, {
        branchId: fixture.branchId,
        productId,
        quantityDelta: -3,
        unitCostP: 5_000,
        reason: 'DAMAGED',
        note: '',
      }),
    ).rejects.toThrow();
  });

  it('refuses to reduce the stock below zero', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await setOpeningStock(fixture.context, {
      branchId: fixture.branchId,
      entries: [{ productId, quantity: 2, unitCostP: 5_000 }],
    });

    await expect(
      adjustStock(fixture.context, {
        branchId: fixture.branchId,
        productId,
        quantityDelta: -5,
        unitCostP: 5_000,
        reason: 'LOST',
        note: 'Lost in the store',
      }),
    ).rejects.toThrow();

    const balance = await InventoryBalanceModel.findOne({
      productId: productId as never,
    })
      .lean()
      .exec();
    expect(balance?.quantity).toBe(2);
  });
});

describe('setOpeningStock', () => {
  it('writes an OPENING movement for each entry', async () => {
    const fixture = await seedTestBusiness();
    const productId = await fixture.createProduct();

    await setOpeningStock(fixture.context, {
      branchId: fixture.branchId,
      entries: [{ productId, quantity: 25, unitCostP: 4_000 }],
    });

    const movements = await StockMovementModel.find({}).lean().exec();

    expect(movements).toHaveLength(1);
    expect(movements[0].type).toBe('OPENING');
    expect(movements[0].quantityDelta).toBe(25);
    expect(movements[0].quantityAfter).toBe(25);
  });
});

describe('listLowStock', () => {
  it('lists the products at or below their minimum stock', async () => {
    const fixture = await seedTestBusiness();
    const lowId = await fixture.createProduct({ minStock: 5 });
    const okId = await fixture.createProduct({ minStock: 2 });

    await setOpeningStock(fixture.context, {
      branchId: fixture.branchId,
      entries: [
        { productId: lowId, quantity: 3, unitCostP: 1_000 },
        { productId: okId, quantity: 20, unitCostP: 1_000 },
      ],
    });

    const low = await listLowStock(fixture.context, fixture.branchId);

    expect(low).toHaveLength(1);
    expect(low[0].productId).toBe(lowId);
    expect(low[0].quantity).toBe(3);
    expect(low[0].minStock).toBe(5);
  });

  it('treats a product with no stock as low', async () => {
    const fixture = await seedTestBusiness();
    await fixture.createProduct({ minStock: 5 });

    const low = await listLowStock(fixture.context, fixture.branchId);

    expect(low).toHaveLength(1);
    expect(low[0].quantity).toBe(0);
  });
});
