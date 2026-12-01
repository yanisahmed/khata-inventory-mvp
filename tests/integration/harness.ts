import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

/**
 * Integration test harness.
 *
 * A single-node REPLICA SET is required because the sale, purchase and
 * payment flows rely on multi-document transactions (plan D2).
 */

let replSet: MongoMemoryReplSet | null = null;

export async function startTestDatabase(): Promise<string> {
  replSet = await MongoMemoryReplSet.create({
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
    },
  });

  const uri = replSet.getUri();
  await mongoose.connect(uri, {
    dbName: 'khatadesk-test',
  });

  return uri;
}

export async function stopTestDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}

/** Clear every collection between tests without dropping indexes. */
export async function clearTestDatabase(): Promise<void> {
  const collections = mongoose.connection.collections;
  await Promise.all(
    Object.values(collections).map((collection) => collection.deleteMany({})),
  );
}

/**
 * Build a test context with a business, branch, user and membership already
 * in the database.
 */
export async function seedTestBusiness(
  overrides: {
    role?: 'OWNER' | 'MANAGER' | 'CASHIER' | 'INVENTORY';
    branchIds?: string[];
  } = {},
) {
  const { Types } = await import('mongoose');
  const { BusinessModel } = await import('@/db/models/business.model');
  const { BranchModel } = await import('@/db/models/branch.model');
  const { CashAccountModel } = await import('@/db/models/cash-account.model');
  const { UserModel } = await import('@/db/models/user.model');
  const { MembershipModel } = await import('@/db/models/membership.model');
  const { ProductModel } = await import('@/db/models/product.model');
  const { CustomerModel } = await import('@/db/models/customer.model');

  const businessId = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const branchId = new Types.ObjectId();
  const cashAccountId = new Types.ObjectId();

  await BusinessModel.create({
    _id: businessId,
    name: 'Test Store',
    type: 'RETAIL',
    currency: 'BDT',
    taxRateBps: 0,
    taxInclusive: false,
    fiscalYearStartMonth: 1,
    creditLimitEnabled: true,
    lowStockNotificationsEnabled: true,
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  await UserModel.create({
    _id: userId,
    email: `owner-${businessId.toHexString()}@test.local`,
    name: 'Test Owner',
    passwordHash: 'not-used-in-tests',
    locale: 'en',
    emailVerifiedAt: new Date(),
  });

  await MembershipModel.create({
    userId,
    role: overrides.role ?? 'OWNER',
    status: 'ACTIVE',
    branchIds: overrides.branchIds
      ? overrides.branchIds.map((id) => new Types.ObjectId(id))
      : [],
    invitedBy: userId,
    joinedAt: new Date(),
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  await BranchModel.create({
    _id: branchId,
    name: 'Main',
    code: 'MAIN',
    isDefault: true,
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  await CashAccountModel.create({
    _id: cashAccountId,
    branchId,
    name: 'Cash in Hand',
    type: 'CASH',
    balanceP: 0,
    openingBalanceP: 0,
    isActive: true,
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  const context = {
    userId: userId.toHexString(),
    businessId: businessId.toHexString(),
    branchIds: [branchId.toHexString()],
    role: overrides.role ?? ('OWNER' as const),
    locale: 'en' as const,
  };

  /** Create a product with an opening stock level. */
  const createProduct = async (options: {
    name?: string;
    costPriceP?: number;
    sellingPriceP?: number;
    quantity?: number;
    minStock?: number;
    unit?: string;
  } = {}) => {
    const productId = new Types.ObjectId();
    await ProductModel.create({
      _id: productId,
      name: options.name ?? 'Test Product',
      sku: `SKU-${productId.toHexString().slice(-6)}`,
      barcode: `88${productId.toHexString().slice(-10)}`,
      unit: options.unit ?? 'PCS',
      costPriceP: options.costPriceP ?? 5_000,
      sellingPriceP: options.sellingPriceP ?? 8_000,
      minStock: options.minStock ?? 2,
      trackStock: true,
      status: 'ACTIVE',
      parentProductId: null,
      businessId,
      createdBy: userId,
      deletedAt: null,
    });
    return productId.toHexString();
  };

  const createCustomer = async (options: {
    name?: string;
    openingBalanceP?: number;
    creditLimitP?: number | null;
  } = {}) => {
    const customerId = new Types.ObjectId();
    await CustomerModel.create({
      _id: customerId,
      name: options.name ?? 'Test Customer',
      openingBalanceP: options.openingBalanceP ?? 0,
      creditLimitP: options.creditLimitP ?? null,
      balanceP: options.openingBalanceP ?? 0,
      status: 'ACTIVE',
      tags: [],
      businessId,
      createdBy: userId,
      deletedAt: null,
    });
    return customerId.toHexString();
  };

  /** Create a supplier with a payable balance. */
  const createSupplier = async (options: {
    name?: string;
    openingBalanceP?: number;
  } = {}) => {
    const { SupplierModel } = await import('@/db/models/supplier.model');
    const supplierId = new Types.ObjectId();
    await SupplierModel.create({
      _id: supplierId,
      name: options.name ?? 'Test Supplier',
      openingBalanceP: options.openingBalanceP ?? 0,
      balanceP: options.openingBalanceP ?? 0,
      status: 'ACTIVE',
      businessId,
      createdBy: userId,
      deletedAt: null,
    });
    return supplierId.toHexString();
  };

  return {
    context,
    businessId: businessId.toHexString(),
    userId: userId.toHexString(),
    branchId: branchId.toHexString(),
    cashAccountId: cashAccountId.toHexString(),
    createProduct,
    createCustomer,
    createSupplier,
  };
}
