import { connectToDatabase } from '@/db/client';
import {
  listInventoryValuation,
  sumSalesAndProfit,
  sumSalesByCategory,
  sumSalesByProduct,
  sumExpenses,
  type DayRange,
} from '@/db/repositories/metrics.repository';
import { getReceivablesAging } from '@/modules/customers/aging';
import { getPayablesAging } from '@/modules/suppliers/aging';
import { listLowStock } from '@/modules/inventory/adjustments';
import { startOfBusinessDay, endOfBusinessDay, toBusinessDay } from '@/modules/common/dates';
import type { AppContext } from '@/types/domain';

/**
 * Reports (plan §11.5).
 *
 * Every report states how it is calculated. The figures are computed from the
 * same sources as the dashboard, so a report and the dashboard can never
 * disagree:
 *
 *   - revenue       : sales value excluding tax (credit sales included)
 *   - gross profit  : revenue − COGS from the cost snapshots
 *   - net profit    : gross profit − recorded expenses (ESTIMATED)
 *   - inventory     : quantity × weighted average cost
 *   - receivables   : the customer ledger, bucketed by age
 *
 * Cash flow is never presented as profit (US-19).
 */

export interface ReportRange {
  /** Business-local day string, 'YYYY-MM-DD'. */
  from: string;
  to: string;
}

export interface SalesSummaryReport {
  revenueP: number;
  grossProfitP: number;
  totalP: number;
  taxP: number;
  expenseP: number;
  /** Gross profit less the recorded expenses. */
  netProfitP: number;
  range: ReportRange;
}

export interface ProductSalesRow {
  productId: string;
  name: string;
  quantity: number;
  revenueP: number;
  profitP: number;
}

export interface CategorySalesRow {
  categoryName: string;
  revenueP: number;
  profitP: number;
}

export interface InventoryValuationRow {
  productId: string;
  name: string;
  quantity: number;
  wacP: number;
  valueP: number;
}

export interface ReportsBundle {
  range: ReportRange;
  sales: SalesSummaryReport;
  byProduct: ProductSalesRow[];
  byCategory: CategorySalesRow[];
  inventory: InventoryValuationRow[];
  inventoryValueP: number;
  lowStockCount: number;
  receivables: Awaited<ReturnType<typeof getReceivablesAging>>;
  payables: Awaited<ReturnType<typeof getPayablesAging>>;
}

/** The day range for a report request. */
function toRange(range: ReportRange): DayRange {
  return {
    from: startOfBusinessDay(range.from),
    to: endOfBusinessDay(range.to),
  };
}

/**
 * The sales summary for a period.
 *
 * The net profit is an ESTIMATE — it excludes depreciation, capital items and
 * accruals, and the dashboard says so too.
 */
export async function getSalesSummary(
  context: AppContext,
  range: ReportRange,
): Promise<SalesSummaryReport> {
  await connectToDatabase();

  const dayRange = toRange(range);

  const [sales, expenses] = await Promise.all([
    sumSalesAndProfit(context, dayRange),
    sumExpenses(context, dayRange),
  ]);

  return {
    revenueP: sales.revenueP,
    grossProfitP: sales.grossProfitP,
    totalP: sales.totalP,
    taxP: sales.taxP,
    expenseP: expenses.totalP,
    netProfitP: sales.grossProfitP - expenses.totalP,
    range,
  };
}

/** Sales by product for a period. */
export async function getSalesByProduct(
  context: AppContext,
  range: ReportRange,
): Promise<ProductSalesRow[]> {
  await connectToDatabase();
  return sumSalesByProduct(context, toRange(range));
}

/** Sales by category for a period. */
export async function getSalesByCategory(
  context: AppContext,
  range: ReportRange,
): Promise<CategorySalesRow[]> {
  await connectToDatabase();
  return sumSalesByCategory(context, toRange(range));
}

/** The inventory valuation at the current weighted average cost. */
export async function getInventoryValuation(
  context: AppContext,
): Promise<{ rows: InventoryValuationRow[]; totalP: number }> {
  await connectToDatabase();

  const rows = await listInventoryValuation(context);
  const totalP = rows.reduce((sum, row) => sum + row.valueP, 0);

  return { rows, totalP };
}

/** Everything the reports screen shows, loaded in one pass. */
export async function getReports(
  context: AppContext,
  range?: ReportRange,
  branchId?: string,
): Promise<ReportsBundle> {
  await connectToDatabase();

  const effective: ReportRange = range ?? {
    from: toBusinessDay(new Date()),
    to: toBusinessDay(new Date()),
  };

  const [sales, byProduct, byCategory, inventory, lowStock, receivables, payables] =
    await Promise.all([
      getSalesSummary(context, effective),
      getSalesByProduct(context, effective),
      getSalesByCategory(context, effective),
      getInventoryValuation(context),
      branchId ? listLowStock(context, branchId) : Promise.resolve([]),
      getReceivablesAging(context),
      getPayablesAging(context),
    ]);

  return {
    range: effective,
    sales,
    byProduct,
    byCategory,
    inventory: inventory.rows,
    inventoryValueP: inventory.totalP,
    lowStockCount: lowStock.length,
    receivables,
    payables,
  };
}
