import { toBusinessDay, startOfBusinessDay, endOfBusinessDay } from '@/modules/common/dates';
import { balanceValueP } from '@/modules/inventory/costing';
import {
  countLowStock,
  countOutOfStock,
  listInventoryBalances,
  listRecentPayments,
  sumCashOnHand,
  sumExpenses,
  sumPayables,
  sumPayments,
  sumPurchases,
  sumReceivables,
  sumSalesAndProfit,
} from '@/db/repositories/metrics.repository';
import type { AppContext } from '@/types/domain';

/**
 * Dashboard metrics (plan §3.1, §11.5).
 *
 * The four money figures are computed independently and deliberately:
 *   - revenue       : sales value excluding tax (includes credit sales)
 *   - cash received : money actually received (excludes credit sales)
 *   - gross profit  : revenue − COGS from the cost snapshots
 *   - net profit    : gross profit − recorded expenses (ESTIMATED)
 *
 * Cash flow is never presented as profit, and credit sales never count as
 * cash received (US-19).
 *
 * The aggregations live in `src/db/repositories/metrics.repository.ts`; this
 * module is the domain-facing API over them.
 */

export interface DashboardMetrics {
  todaySalesP: number;
  todayPurchasesP: number;
  todayCashReceivedP: number;
  todayCashPaidP: number;
  revenueP: number;
  cashOnHandP: number;
  grossProfitP: number;
  netProfitP: number;
  receivablesP: number;
  payablesP: number;
  inventoryValueP: number;
  lowStockCount: number;
  outOfStockCount: number;
  recentTransactions: Array<{
    id: string;
    description: string;
    amountP: number;
    direction: 'IN' | 'OUT';
    occurredAt: Date;
  }>;
}

export async function getDashboardMetrics(
  context: AppContext,
  options: { day?: string } = {},
): Promise<DashboardMetrics> {
  const today = options.day ?? toBusinessDay();
  const range = {
    from: startOfBusinessDay(today),
    to: endOfBusinessDay(today),
  };

  const [
    daySales,
    allTime,
    todayCashIn,
    todayCashOut,
    allTimeExpenses,
    todayPurchases,
  ] = await Promise.all([
    sumSalesAndProfit(context, range),
    sumSalesAndProfit(context),
    sumPayments(context, 'IN', range),
    sumPayments(context, 'OUT', range),
    sumExpenses(context),
    sumPurchases(context, range),
  ]);

  const [receivablesP, payablesP, cashOnHandP, balances, lowStockCount, outOfStockCount] =
    await Promise.all([
      sumReceivables(context),
      sumPayables(context),
      sumCashOnHand(context),
      listInventoryBalances(context),
      countLowStock(context),
      countOutOfStock(context),
    ]);

  const inventoryValueP = balances.reduce(
    (sum, balance) => sum + balanceValueP(balance),
    0,
  );

  // Net profit is estimated: gross profit less the recorded expenses.
  const netProfitP = allTime.grossProfitP - allTimeExpenses.totalP;

  const recentPayments = await listRecentPayments(context);

  return {
    todaySalesP: daySales.totalP,
    todayPurchasesP: todayPurchases,
    todayCashReceivedP: todayCashIn,
    todayCashPaidP: todayCashOut,
    revenueP: allTime.revenueP,
    cashOnHandP,
    grossProfitP: allTime.grossProfitP,
    netProfitP,
    receivablesP,
    payablesP,
    inventoryValueP,
    lowStockCount,
    outOfStockCount,
    recentTransactions: recentPayments.map((payment) => ({
      id: String(payment._id),
      description: `${payment.direction === 'IN' ? '↓' : '↑'} ${payment.method}`,
      amountP: payment.amountP,
      direction: payment.direction,
      occurredAt: payment.occurredAt,
    })),
  };
}
