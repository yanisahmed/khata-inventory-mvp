import { PageHeader, MetricCard, EmptyState } from '@/components/shared/display';
import { MoneyText } from '@/components/shared/display';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator } from '@/i18n';
import { cookies } from 'next/headers';
import { localeFromCookie } from '@/i18n';
import { getDashboardMetrics } from '@/modules/reports/metrics';
import { connection } from 'next/server';
/**
 * This route needs the session and the database at request time, so it is
 * rendered on demand rather than prerendered.
 */
export const instant = false;

/**
 * Dashboard (plan Â§3.1, Â§5.2).
 *
 * The four money cards are deliberately distinct: revenue, cash received,
 * gross profit and estimated net profit are never conflated (US-19).
 */
export default async function DashboardPage() {
  await connection();

  const context = await requirePageContext('DASHBOARD_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const metrics = await getDashboardMetrics(context);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title={t('dashboard.title')} />

      <section aria-label={t('dashboard.title')} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label={t('dashboard.todaySales')}
          value={<MoneyText poisha={metrics.todaySalesP} locale={locale} />}
        />
        <MetricCard
          label={t('dashboard.todayPurchases')}
          value={<MoneyText poisha={metrics.todayPurchasesP} locale={locale} />}
        />
        <MetricCard
          label={t('dashboard.cashReceived')}
          value={<MoneyText poisha={metrics.todayCashReceivedP} locale={locale} />}
          tone="success"
          hint={t('dashboard.revenueNote')}
        />
        <MetricCard
          label={t('dashboard.cashPaid')}
          value={<MoneyText poisha={metrics.todayCashPaidP} locale={locale} />}
          tone="destructive"
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label={t('dashboard.revenue')}
          value={<MoneyText poisha={metrics.revenueP} locale={locale} />}
          tone="primary"
          hint={t('dashboard.revenueNote')}
        />
        <MetricCard
          label={t('dashboard.grossProfit')}
          value={<MoneyText poisha={metrics.grossProfitP} locale={locale} />}
          tone="primary"
        />
        <MetricCard
          label={t('dashboard.netProfit')}
          value={<MoneyText poisha={metrics.netProfitP} locale={locale} />}
          tone={metrics.netProfitP >= 0 ? 'success' : 'destructive'}
          hint={t('dashboard.estimatedNote')}
        />
        <MetricCard
          label={t('dashboard.inventoryValue')}
          value={<MoneyText poisha={metrics.inventoryValueP} locale={locale} />}
        />
        <MetricCard
          label={t('dashboard.receivables')}
          value={<MoneyText poisha={metrics.receivablesP} locale={locale} />}
          tone={metrics.receivablesP > 0 ? 'warning' : 'default'}
        />
        <MetricCard
          label={t('dashboard.payables')}
          value={<MoneyText poisha={metrics.payablesP} locale={locale} />}
          tone={metrics.payablesP > 0 ? 'warning' : 'default'}
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <MetricCard
          label={t('dashboard.cashPosition')}
          value={<MoneyText poisha={metrics.cashOnHandP} locale={locale} />}
          tone="success"
        />
        <MetricCard
          label={t('dashboard.lowStock')}
          value={metrics.lowStockCount}
          tone={metrics.lowStockCount > 0 ? 'warning' : 'default'}
        />
        <MetricCard
          label={t('dashboard.outOfStock')}
          value={metrics.outOfStockCount}
          tone={metrics.outOfStockCount > 0 ? 'destructive' : 'default'}
        />
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
          {t('dashboard.recentTransactions')}
        </h2>
        {metrics.recentTransactions.length === 0 ? (
          <EmptyState title={t('common.empty')} />
        ) : (
          <ul className="divide-y divide-border rounded-[var(--radius)] border border-border bg-surface">
            {metrics.recentTransactions.map((transaction) => (
              <li
                key={transaction.id}
                className="flex items-center justify-between gap-3 p-3 text-sm"
              >
                <span className="min-w-0 truncate">
                  {transaction.description}
                </span>
                <MoneyText
                  poisha={transaction.amountP}
                  locale={locale}
                  signed
                  className={
                    transaction.direction === 'IN'
                      ? 'text-success'
                      : 'text-destructive'
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}