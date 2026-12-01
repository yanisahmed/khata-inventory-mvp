import mongoose from 'mongoose';
import { connectToDatabase, disconnectFromDatabase } from '@/db/client';

/**
 * Ensure every declared index exists (plan §14.3).
 *
 * Mongoose creates an index when it first sees a document, so a fresh
 * deployment has no indexes until the first write — and a unique index that
 * arrives late cannot be enforced retroactively. This script creates every
 * declared index up front.
 *
 * Run with: npm run ensure-indexes
 */

/**
 * Load the models whose indexes must exist.
 *
 * The models are imported inside the function rather than at the top level:
 * a top-level `await` would force the file to be an ES module, and this
 * script runs through `tsx` as CommonJS.
 */
async function loadModels(): Promise<
  Array<{ name: string; model: { createIndexes: () => Promise<unknown> } }>
> {
  const [
    auditLog,
    branch,
    business,
    cashAccount,
    cashReconciliation,
    category,
    counter,
    customer,
    customerLedgerEntry,
    expense,
    inventoryBalance,
    membership,
    notification,
    payment,
    product,
    purchase,
    sale,
    stockMovement,
    supplier,
    supplierLedgerEntry,
    user,
    auth,
  ] = await Promise.all([
    import('@/db/models/audit-log.model'),
    import('@/db/models/branch.model'),
    import('@/db/models/business.model'),
    import('@/db/models/cash-account.model'),
    import('@/db/models/cash-reconciliation.model'),
    import('@/db/models/category.model'),
    import('@/db/models/counter.model'),
    import('@/db/models/customer.model'),
    import('@/db/models/customer-ledger-entry.model'),
    import('@/db/models/expense.model'),
    import('@/db/models/inventory-balance.model'),
    import('@/db/models/membership.model'),
    import('@/db/models/notification.model'),
    import('@/db/models/payment.model'),
    import('@/db/models/product.model'),
    import('@/db/models/purchase.model'),
    import('@/db/models/sale.model'),
    import('@/db/models/stock-movement.model'),
    import('@/db/models/supplier.model'),
    import('@/db/models/supplier-ledger-entry.model'),
    import('@/db/models/user.model'),
    import('@/db/models/auth.model'),
  ]);

  return [
    { name: 'AuditLog', model: auditLog.AuditLogModel },
    { name: 'Branch', model: branch.BranchModel },
    { name: 'Business', model: business.BusinessModel },
    { name: 'CashAccount', model: cashAccount.CashAccountModel },
    { name: 'CashReconciliation', model: cashReconciliation.CashReconciliationModel },
    { name: 'Category', model: category.CategoryModel },
    { name: 'Counter', model: counter.CounterModel },
    { name: 'Customer', model: customer.CustomerModel },
    { name: 'CustomerLedgerEntry', model: customerLedgerEntry.CustomerLedgerEntryModel },
    { name: 'Expense', model: expense.ExpenseModel },
    { name: 'InventoryBalance', model: inventoryBalance.InventoryBalanceModel },
    { name: 'Membership', model: membership.MembershipModel },
    { name: 'Notification', model: notification.NotificationModel },
    { name: 'Payment', model: payment.PaymentModel },
    { name: 'Product', model: product.ProductModel },
    { name: 'Purchase', model: purchase.PurchaseModel },
    { name: 'Sale', model: sale.SaleModel },
    { name: 'StockMovement', model: stockMovement.StockMovementModel },
    { name: 'Supplier', model: supplier.SupplierModel },
    { name: 'SupplierLedgerEntry', model: supplierLedgerEntry.SupplierLedgerEntryModel },
    { name: 'User', model: user.UserModel },
    { name: 'Account', model: auth.AccountModel },
    { name: 'Session', model: auth.SessionModel },
    { name: 'VerificationToken', model: auth.VerificationTokenModel },
  ];
}

async function main(): Promise<void> {
  await connectToDatabase();

  const models = await loadModels();

  console.log('Ensuring indexes...');

  for (const { name, model } of models) {
    // `syncIndexes` drops indexes that are not declared in the schema, which
    // would remove an index a migration added on purpose. `createIndexes`
    // only creates what is missing.
    await model.createIndexes();
    console.log(`  ok ${name}`);
  }

  const collections = await mongoose.connection.db!.collections();

  for (const collection of collections) {
    const indexes = await collection.indexes();
    console.log(`  ${collection.collectionName}: ${indexes.length} index(es)`);
  }

  console.log('All indexes are in place.');
}

main()
  .then(async () => {
    await disconnectFromDatabase();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('Failed to ensure indexes:', error);
    await disconnectFromDatabase();
    process.exit(1);
  });
