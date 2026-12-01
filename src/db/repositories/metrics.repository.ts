import { Types } from 'mongoose';
import { SaleModel } from '../models/sale.model';
import { PaymentModel } from '../models/payment.model';
import { ExpenseModel } from '../models/expense.model';
import { InventoryBalanceModel } from '../models/inventory-balance.model';
import { CustomerModel } from '../models/customer.model';
import { SupplierModel } from '../models/supplier.model';
import { ProductModel } from '../models/product.model';
import { CategoryModel } from '../models/category.model';
import { CashAccountModel } from '../models/cash-account.model';
import { PurchaseModel } from '../models/purchase.model';
import type { AppContext } from '@/types/domain';

/**
 * Reporting aggregation repository (plan Â§12, Â§11.5).
 *
 * Every figure the dashboard and the reports show is computed here from
 * business-scoped queries, so the report layer never reaches into a Mongoose
 * model directly.
 */

export interface DayRange {
  from: Date;
  to: Date;
}

/** The completed (not voided) sales of a business. */
export async function sumSalesAndProfit(
  context: AppContext,
  range?: DayRange,
): Promise<{ revenueP: number; grossProfitP: number; totalP: number; taxP: number }> {
  const businessId = new Types.ObjectId(context.businessId);

  const match: Record<string, unknown> = {
    businessId,
    status: { $ne: 'VOIDED' },
    deletedAt: null,
  };

  if (range) {
    match.createdAt = { $gte: range.from, $lte: range.to };
  }

  const result = await SaleModel.aggregate<{
    _id: null;
    revenueP: number;
    grossProfitP: number;
    totalP: number;
    taxP: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: null,
        revenueP: { $sum: { $subtract: ['$totals.totalP', '$totals.taxP'] } },
        grossProfitP: {
          $sum: {
            // Gross profit = revenue âˆ’ COGS, and revenue is tax-exclusive.
            $subtract: [
              { $subtract: ['$totals.totalP', '$totals.taxP'] },
              '$costTotalP',
            ],
          },
        },
        totalP: { $sum: '$totals.totalP' },
        taxP: { $sum: '$totals.taxP' },
      },
    },
  ]).exec();

  const row = result[0];

  return {
    revenueP: row?.revenueP ?? 0,
    grossProfitP: row?.grossProfitP ?? 0,
    totalP: row?.totalP ?? 0,
    taxP: row?.taxP ?? 0,
  };
}

/** The sum of payments in one direction over a period. */
export async function sumPayments(
  context: AppContext,
  direction: 'IN' | 'OUT',
  range?: DayRange,
): Promise<number> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    direction,
    deletedAt: null,
  };

  if (range) {
    match.occurredAt = { $gte: range.from, $lte: range.to };
  }

  const result = await PaymentModel.aggregate<{ _id: null; totalP: number }>([
    { $match: match },
    { $group: { _id: null, totalP: { $sum: '$amountP' } } },
  ]).exec();

  return result[0]?.totalP ?? 0;
}

/** The sum of the recorded expenses. */
export async function sumExpenses(
  context: AppContext,
  range?: DayRange,
): Promise<{ totalP: number; operatingP: number; otherP: number }> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    isVoided: false,
    deletedAt: null,
  };

  if (range) {
    match.occurredAt = { $gte: range.from, $lte: range.to };
  }

  const result = await ExpenseModel.aggregate<{
    _id: null;
    totalP: number;
    operatingP: number;
    otherP: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: null,
        totalP: { $sum: '$amountP' },
        operatingP: {
          $sum: {
            $cond: [
              { $eq: ['$classification', 'OPERATING'] },
              '$amountP',
              0,
            ],
          },
        },
        otherP: {
          $sum: {
            $cond: [{ $eq: ['$classification', 'OTHER'] }, '$amountP', 0],
          },
        },
      },
    },
  ]).exec();

  const row = result[0];

  return {
    totalP: row?.totalP ?? 0,
    operatingP: row?.operatingP ?? 0,
    otherP: row?.otherP ?? 0,
  };
}

/** The total customer receivables (the cached balances). */
export async function sumReceivables(context: AppContext): Promise<number> {
  const result = await CustomerModel.aggregate<{ _id: null; totalP: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(context.businessId),
        deletedAt: null,
      },
    },
    { $group: { _id: null, totalP: { $sum: '$balanceP' } } },
  ]).exec();

  return result[0]?.totalP ?? 0;
}

/** The total supplier payables (the cached balances). */
export async function sumPayables(context: AppContext): Promise<number> {
  const result = await SupplierModel.aggregate<{ _id: null; totalP: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(context.businessId),
        deletedAt: null,
      },
    },
    { $group: { _id: null, totalP: { $sum: '$balanceP' } } },
  ]).exec();

  return result[0]?.totalP ?? 0;
}

/**
 * The value of the purchases received over a period.
 *
 * The payable grows when goods are received, not when the order is created,
 * so the figure is the sum of the received totals (plan Â§8.5).
 */
export async function sumPurchases(
  context: AppContext,
  range?: DayRange,
): Promise<number> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    status: { $ne: 'CANCELLED' },
    deletedAt: null,
  };

  if (range) {
    match.receivedAt = { $gte: range.from, $lte: range.to };
  }

  const result = await PurchaseModel.aggregate<{ _id: null; totalP: number }>([
    { $match: match },
    { $group: { _id: null, totalP: { $sum: '$totals.totalP' } } },
  ]).exec();

  return result[0]?.totalP ?? 0;
}

/** The balances of the active cash accounts. */
export async function sumCashOnHand(context: AppContext): Promise<number> {
  const accounts = await CashAccountModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
    isActive: true,
  })
    .select('balanceP')
    .lean()
    .exec();

  return accounts.reduce((sum, account) => sum + account.balanceP, 0);
}

/** The inventory balances for a business. */
export async function listInventoryBalances(
  context: AppContext,
  branchId?: string,
): Promise<Array<{ quantity: number; wacP: number }>> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (branchId) {
    match.branchId = new Types.ObjectId(branchId);
  }

  return InventoryBalanceModel.find(match)
    .select('quantity wacP')
    .lean()
    .exec() as unknown as Promise<Array<{ quantity: number; wacP: number }>>;
}

/** The most recent payments, for the dashboard activity feed. */
export async function listRecentPayments(
  context: AppContext,
  limit = 8,
): Promise<
  Array<{
    _id: Types.ObjectId;
    amountP: number;
    direction: 'IN' | 'OUT';
    occurredAt: Date;
    method: string;
    entityType: string;
  }>
> {
  return PaymentModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .sort({ occurredAt: -1 })
    .limit(limit)
    .select('amountP direction occurredAt method entityType')
    .lean()
    .exec() as unknown as Promise<
    Array<{
      _id: Types.ObjectId;
      amountP: number;
      direction: 'IN' | 'OUT';
      occurredAt: Date;
      method: string;
      entityType: string;
    }>
  >;
}

/**
 * Count the active products at or below their minimum stock.
 *
 * The join is on `$_id` Uncategorised the product's own id Uncategorised so a top-level product is
 * matched against its own balance row.
 */
export async function countLowStock(context: AppContext): Promise<number> {
  const result = await ProductModel.aggregate<{ _id: null; count: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(context.businessId),
        status: 'ACTIVE',
        deletedAt: null,
      },
    },
    {
      $lookup: {
        from: 'inventory_balances',
        let: { productId: '$_id', biz: '$businessId' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$productId', '$$productId'] },
                  { $eq: ['$businessId', '$$biz'] },
                ],
              },
            },
          },
        ],
        as: 'balances',
      },
    },
    { $unwind: '$balances' },
    { $match: { $expr: { $lte: ['$balances.quantity', '$minStock'] } } },
    { $count: 'count' },
  ]).exec();

  return result[0]?.count ?? 0;
}

/** Count the active products with no stock at all. */
export async function countOutOfStock(context: AppContext): Promise<number> {
  const result = await ProductModel.aggregate<{ _id: null; count: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(context.businessId),
        status: 'ACTIVE',
        deletedAt: null,
      },
    },
    {
      $lookup: {
        from: 'inventory_balances',
        let: { productId: '$_id', biz: '$businessId' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$productId', '$$productId'] },
                  { $eq: ['$businessId', '$$biz'] },
                ],
              },
            },
          },
        ],
        as: 'balances',
      },
    },
    { $unwind: '$balances' },
    { $match: { $expr: { $lte: ['$balances.quantity', 0] } } },
    { $count: 'count' },
  ]).exec();

  return result[0]?.count ?? 0;
}

/**
 * Sales grouped by product over a period.
 *
 * The revenue is tax-exclusive and the profit is revenue minus the cost
 * snapshot taken at the time of the sale (plan Â§11.5).
 */
export async function sumSalesByProduct(
  context: AppContext,
  range?: DayRange,
): Promise<
  Array<{
    productId: string;
    name: string;
    quantity: number;
    revenueP: number;
    profitP: number;
  }>
> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    status: { $ne: 'VOIDED' },
    deletedAt: null,
  };

  if (range) {
    match.createdAt = { $gte: range.from, $lte: range.to };
  }

  const result = await SaleModel.aggregate<{
    _id: { productId: string; name: string };
    quantity: number;
    revenueP: number;
    profitP: number;
  }>([
    { $match: match },
    { $unwind: '$items' },
    {
      $group: {
        _id: { productId: '$items.productId', name: '$items.name' },
        quantity: { $sum: '$items.quantity' },
        revenueP: {
          $sum: { $subtract: ['$items.lineTotalP', '$items.taxP'] },
        },
        profitP: {
          $sum: {
            $subtract: [
              { $subtract: ['$items.lineTotalP', '$items.taxP'] },
              '$items.cogsP',
            ],
          },
        },
      },
    },
    { $sort: { revenueP: -1 } },
  ]).exec();

  return result.map((row) => ({
    // The aggregation yields a raw ObjectId; normalise it to the string form
    // every other repository returns.
    productId: String(row._id.productId),
    name: row._id.name,
    quantity: row.quantity,
    revenueP: row.revenueP,
    profitP: row.profitP,
  }));
}

/**
 * Sales grouped by product category over a period.
 *
 * The category comes from the product document, so a product added to a
 * category after the sale is counted under that category today.
 */
export async function sumSalesByCategory(
  context: AppContext,
  range?: DayRange,
): Promise<Array<{ categoryName: string; revenueP: number; profitP: number }>> {
  const match: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    status: { $ne: 'VOIDED' },
    deletedAt: null,
  };

  if (range) {
    match.createdAt = { $gte: range.from, $lte: range.to };
  }

  const categories = await CategoryModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .select('_id name')
    .lean()
    .exec();

  const categoryNameById = new Map(
    categories.map((category) => [String(category._id), category.name]),
  );

  const products = await ProductModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  })
    .select('_id categoryId')
    .lean()
    .exec();

  const categoryNameByProduct = new Map(
    products.map((product) => [
      String(product._id),
      product.categoryId
        ? (categoryNameById.get(String(product.categoryId)) ?? 'Uncategorised')
        : 'Uncategorised',
    ]),
  );

  const rows = await sumSalesByProduct(context, range);

  const byCategory = new Map<string, { revenueP: number; profitP: number }>();

  for (const row of rows) {
    // The aggregation yields a raw ObjectId, while the map is keyed by the
    // string form — the lookup must use the same key shape.
    const categoryName =
      categoryNameByProduct.get(String(row.productId)) ?? 'Uncategorised';
    const current = byCategory.get(categoryName) ?? { revenueP: 0, profitP: 0 };
    byCategory.set(categoryName, {
      revenueP: current.revenueP + row.revenueP,
      profitP: current.profitP + row.profitP,
    });
  }

  return [...byCategory.entries()]
    .map(([categoryName, totals]) => ({
      categoryName,
      revenueP: totals.revenueP,
      profitP: totals.profitP,
    }))
    .sort((a, b) => b.revenueP - a.revenueP);
}

/**
 * The inventory valuation at the current weighted average cost.
 *
 * The value is the sum of `quantity Ã— WAC` over every balance row, so it is
 * the same figure the dashboard shows (plan Â§11.5).
 */
export async function listInventoryValuation(
  context: AppContext,
): Promise<
  Array<{
    productId: string;
    name: string;
    quantity: number;
    wacP: number;
    valueP: number;
  }>
> {
  const balances = await InventoryBalanceModel.find({
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
    quantity: { $gt: 0 },
  })
    .select('productId quantity wacP')
    .lean()
    .exec();

  if (balances.length === 0) return [];

  const products = await ProductModel.find({
    _id: { $in: balances.map((balance) => balance.productId) },
  })
    .select('name')
    .lean()
    .exec();

  const nameByProduct = new Map(
    products.map((product) => [String(product._id), product.name]),
  );

  return balances
    .map((balance) => ({
      productId: String(balance.productId),
      name: nameByProduct.get(String(balance.productId)) ?? 'Uncategorised',
      quantity: balance.quantity,
      wacP: balance.wacP,
      valueP: Math.round(balance.quantity * balance.wacP),
    }))
    .sort((a, b) => b.valueP - a.valueP);
}
