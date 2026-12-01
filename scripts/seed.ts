import { Types } from 'mongoose';
import { connectToDatabase, disconnectFromDatabase } from '@/db/client';
import { hashPassword } from '@/lib/password';

/**
 * Demo seed script.
 *
 * Creates a business, a branch, a cash account, a catalog, some customers and
 * suppliers, and a team — enough to click through every screen.
 *
 * The script refuses to run unless `SEED_ALLOW=true` is set, so it can never
 * touch a production database by accident (see `.env.example`).
 *
 * Run with: SEED_ALLOW=true npm run seed
 */

const DEMO_EMAIL = process.env.SEED_EMAIL ?? 'owner@khata.test';
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'KhataDemo123!';

function assertAllowed(): void {
  if (process.env.SEED_ALLOW !== 'true') {
    console.error(
      'Refusing to seed: set SEED_ALLOW=true to run the demo seed script.',
    );
    process.exit(1);
  }
}

/** The demo catalog — prices in poisha. */
const PRODUCTS = [
  { name: 'চাল ৫ কেজি', sku: 'RICE-5KG', costPriceP: 420_00, sellingPriceP: 520_00, minStock: 10, unit: 'KG' },
  { name: 'ডাল ১ কেজি', sku: 'LENTIL-1KG', costPriceP: 120_00, sellingPriceP: 145_00, minStock: 15, unit: 'KG' },
  { name: 'তেল ১ লিটার', sku: 'OIL-1L', costPriceP: 160_00, sellingPriceP: 190_00, minStock: 12, unit: 'L' },
  { name: 'চিনি ১ কেজি', sku: 'SUGAR-1KG', costPriceP: 95_00, sellingPriceP: 118_00, minStock: 20, unit: 'KG' },
  { name: 'আটা ১ কেজি', sku: 'FLOUR-1KG', costPriceP: 55_00, sellingPriceP: 70_00, minStock: 25, unit: 'KG' },
  { name: 'আয়না ১ কেজি', sku: 'SUGAR-1KG-I', costPriceP: 88_00, sellingPriceP: 110_00, minStock: 8, unit: 'KG' },
  { name: 'লবণ ১ কেজি', sku: 'SALT-1KG', costPriceP: 28_00, sellingPriceP: 38_00, minStock: 30, unit: 'KG' },
  { name: 'বেসন ৫০০ গ্রাম', sku: 'BESAN-500G', costPriceP: 70_00, sellingPriceP: 92_00, minStock: 6, unit: 'G' },
];

const CUSTOMERS = [
  { name: 'রহিম উদ্দিন', phone: '01711000001', openingBalanceP: 1_250_00 },
  { name: 'সেলিম মিয়া', phone: '01711000002', openingBalanceP: 0 },
  { name: 'জব্বার হোসেন', phone: '01711000003', openingBalanceP: 4_800_00, creditLimitP: 50_000_00 },
  { name: 'নুরুল ইসলাম', phone: '01711000004', openingBalanceP: 0 },
  { name: 'আমিনা বেগম', phone: '01711000005', openingBalanceP: 750_00 },
];

const SUPPLIERS = [
  { name: 'গ্রামীণ ট্রেডার্স', phone: '01822000001', openingBalanceP: 6_000_00 },
  { name: 'স্টার ডিস্ট্রিবিউটর', phone: '01822000002', openingBalanceP: 0 },
  { name: 'আল্ট্রা ফুডস', phone: '01822000003', openingBalanceP: 2_400_00 },
];

async function main(): Promise<void> {
  assertAllowed();

  await connectToDatabase();

  const { BusinessModel } = await import('@/db/models/business.model');
  const { BranchModel } = await import('@/db/models/branch.model');
  const { CashAccountModel } = await import('@/db/models/cash-account.model');
  const { UserModel } = await import('@/db/models/user.model');
  const { MembershipModel } = await import('@/db/models/membership.model');
  const { ProductModel } = await import('@/db/models/product.model');
  const { CategoryModel } = await import('@/db/models/category.model');
  const { CustomerModel } = await import('@/db/models/customer.model');
  const { CustomerLedgerEntryModel } = await import(
    '@/db/models/customer-ledger-entry.model'
  );
  const { SupplierModel } = await import('@/db/models/supplier.model');
  const { SupplierLedgerEntryModel } = await import(
    '@/db/models/supplier-ledger-entry.model'
  );
  const { InventoryBalanceModel } = await import(
    '@/db/models/inventory-balance.model'
  );
  const { StockMovementModel } = await import(
    '@/db/models/stock-movement.model'
  );

  const existing = await UserModel.findOne({ email: DEMO_EMAIL }).lean().exec();

  if (existing) {
    console.log(
      `The demo user ${DEMO_EMAIL} already exists — nothing to seed.`,
    );
    return;
  }

  const businessId = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const branchId = new Types.ObjectId();
  const cashAccountId = new Types.ObjectId();

  await BusinessModel.create({
    _id: businessId,
    name: 'পরিচয় গ্রোসারি',
    type: 'RETAIL',
    addressLine: 'বাজার রোড',
    city: 'ঢাকা',
    country: 'BD',
    phone: '01900000000',
    email: DEMO_EMAIL,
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
    email: DEMO_EMAIL,
    name: 'দোকান মালিক',
    passwordHash: await hashPassword(DEMO_PASSWORD),
    locale: 'bn',
    emailVerifiedAt: new Date(),
  });

  await MembershipModel.create({
    userId,
    role: 'OWNER',
    status: 'ACTIVE',
    branchIds: [],
    invitedBy: userId,
    joinedAt: new Date(),
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  await BranchModel.create({
    _id: branchId,
    name: 'প্রধান শাখা',
    code: 'MAIN',
    isDefault: true,
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  await CashAccountModel.create([
    {
      _id: cashAccountId,
      branchId,
      name: 'হাতে নগদ',
      type: 'CASH',
      balanceP: 50_000_00,
      openingBalanceP: 50_000_00,
      isActive: true,
      businessId,
      createdBy: userId,
      deletedAt: null,
    },
    {
      branchId,
      name: 'বিকাশ',
      type: 'MFS',
      provider: 'BKASH',
      balanceP: 10_000_00,
      openingBalanceP: 10_000_00,
      isActive: true,
      businessId,
      createdBy: userId,
      deletedAt: null,
    },
  ]);

  const grocery = await CategoryModel.create({
    name: 'মুদি খাদ্য',
    businessId,
    createdBy: userId,
    deletedAt: null,
  });

  const products = await ProductModel.create(
    PRODUCTS.map((product) => ({
      name: product.name,
      sku: product.sku,
      barcode: `88${Math.floor(Math.random() * 1e10)
        .toString()
        .padStart(10, '0')}`,
      categoryId: grocery._id,
      unit: product.unit,
      costPriceP: product.costPriceP,
      sellingPriceP: product.sellingPriceP,
      minStock: product.minStock,
      trackStock: true,
      status: 'ACTIVE',
      parentProductId: null,
      businessId,
      createdBy: userId,
      deletedAt: null,
    })),
  );

  // Opening stock, written as movements so the ledger and the balance agree.
  await StockMovementModel.create(
    products.map((product: { _id: Types.ObjectId; costPriceP: number }, index: number) => ({
      branchId,
      productId: product._id,
      type: 'OPENING',
      referenceType: 'OPENING',
      quantityDelta: 40 + index * 5,
      quantityBefore: 0,
      quantityAfter: 40 + index * 5,
      unitCostP: product.costPriceP,
      reason: 'OPENING',
      note: 'Opening stock',
      performedBy: userId,
      businessId,
      createdBy: userId,
      deletedAt: null,
    })),
  );

  await InventoryBalanceModel.create(
    products.map((product: { _id: Types.ObjectId; costPriceP: number }, index: number) => ({
      branchId,
      productId: product._id,
      quantity: 40 + index * 5,
      wacP: product.costPriceP,
      businessId,
      createdBy: userId,
      deletedAt: null,
    })),
  );

  const customers = await CustomerModel.create(
    CUSTOMERS.map((customer) => ({
      name: customer.name,
      phone: customer.phone,
      openingBalanceP: customer.openingBalanceP,
      creditLimitP: customer.creditLimitP ?? null,
      // The balance starts at zero — the OPENING ledger entry below is
      // authoritative. Pre-setting it would count the opening balance twice.
      balanceP: 0,
      status: 'ACTIVE',
      tags: [],
      businessId,
      createdBy: userId,
      deletedAt: null,
    })),
  );

  await CustomerLedgerEntryModel.create(
    customers
      .filter((customer: { openingBalanceP: number }) => customer.openingBalanceP > 0)
      .map((customer: { _id: Types.ObjectId; openingBalanceP: number }) => ({
        customerId: customer._id,
        branchId,
        type: 'OPENING',
        direction: 'DEBIT',
        amountP: customer.openingBalanceP,
        balanceAfterP: customer.openingBalanceP,
        referenceType: 'MANUAL',
        note: 'Opening balance',
        occurredAt: new Date(),
        businessId,
        createdBy: userId,
        deletedAt: null,
      })),
  );

  // Reconcile the cached balance with the ledger: the ledger is authoritative
  // and the OPENING entry above already carries the opening balance, so the
  // cached value must equal the ledger sum (a debit-positive sum).
  await CustomerModel.bulkWrite(
    customers
      .filter((customer: { openingBalanceP: number }) => customer.openingBalanceP > 0)
      .map((customer: { _id: Types.ObjectId; openingBalanceP: number }) => ({
        updateOne: {
          filter: { _id: customer._id },
          update: { $set: { balanceP: customer.openingBalanceP } },
        },
      })),
  );

  const suppliers = await SupplierModel.create(
    SUPPLIERS.map((supplier) => ({
      name: supplier.name,
      phone: supplier.phone,
      openingBalanceP: supplier.openingBalanceP,
      // The balance starts at zero — the OPENING ledger entry below is
      // authoritative. Pre-setting it would count the opening balance twice.
      balanceP: 0,
      status: 'ACTIVE',
      businessId,
      createdBy: userId,
      deletedAt: null,
    })),
  );

  await SupplierLedgerEntryModel.create(
    suppliers
      .filter((supplier: { openingBalanceP: number }) => supplier.openingBalanceP > 0)
      .map((supplier: { _id: Types.ObjectId; openingBalanceP: number }) => ({
        supplierId: supplier._id,
        branchId,
        type: 'OPENING',
        direction: 'CREDIT',
        amountP: supplier.openingBalanceP,
        balanceAfterP: supplier.openingBalanceP,
        referenceType: 'MANUAL',
        note: 'Opening balance',
        occurredAt: new Date(),
        businessId,
        createdBy: userId,
        deletedAt: null,
      })),
  );

  // Reconcile the cached balance with the ledger (a credit-positive sum).
  await SupplierModel.bulkWrite(
    suppliers
      .filter((supplier: { openingBalanceP: number }) => supplier.openingBalanceP > 0)
      .map((supplier: { _id: Types.ObjectId; openingBalanceP: number }) => ({
        updateOne: {
          filter: { _id: supplier._id },
          update: { $set: { balanceP: supplier.openingBalanceP } },
        },
      })),
  );

  console.log('Seeded the demo business:');
  console.log(`  Business  : পরিচয় গ্রোসারি`);
  console.log(`  Sign in   : ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`  Products  : ${products.length}`);
  console.log(`  Customers : ${customers.length}`);
  console.log(`  Suppliers : ${suppliers.length}`);
}

main()
  .then(async () => {
    await disconnectFromDatabase();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('Seed failed:', error);
    await disconnectFromDatabase();
    process.exit(1);
  });
