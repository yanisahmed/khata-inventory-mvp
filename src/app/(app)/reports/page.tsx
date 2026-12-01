import { PageHeader, EmptyState, MoneyText, MetricCard } from '@/components/shared/display';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { getReports } from '@/modules/reports/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Reports (plan Â§5.2, screen 22).
 *
 * Every figure on this page states how it is calculated, because a number the
 * owner cannot explain is a number they cannot act on (plan Â§11.5).
 */
export default async function ReportsPage() {
  await connection();

  const context = await requirePageContext('REPORT_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const branches = await branchRepository.list(context);
  const branchId = String(branches[0]?._id ?? '');

  const reports = await getReports(context, undefined, branchId || undefined);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <PageHeader title={t('report.title')} />

      <section aria-label={t('report.group.sales')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label={t('dashboard.revenue')}
            value={<MoneyText poisha={reports.sales.revenueP} locale={locale} />}
            hint={t('dashboard.revenueNote')}
          />
          <MetricCard
            label={t('dashboard.grossProfit')}
            value={<MoneyText poisha={reports.sales.grossProfitP} locale={locale} />}
            tone="success"
          />
          <MetricCard
            label={t('dashboard.netProfit')}
            value={<MoneyText poisha={reports.sales.netProfitP} locale={locale} />}
            hint={t('dashboard.estimatedNote')}
            tone={reports.sales.netProfitP >= 0 ? 'success' : 'destructive'}
          />
          <MetricCard
            label={t('dashboard.inventoryValue')}
            value={<MoneyText poisha={reports.inventoryValueP} locale={locale} />}
          />
        </div>
      </section>

      <section aria-label={t('report.group.receivables')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <MetricCard
            label={t('dashboard.receivables')}
            value={<MoneyText poisha={reports.receivables.totalP} locale={locale} />}
          />
          <MetricCard
            label={t('dashboard.payables')}
            value={<MoneyText poisha={reports.payables.totalP} locale={locale} />}
          />
          <MetricCard
            label={t('dashboard.lowStock')}
            value={reports.lowStockCount}
          />
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('report.salesByProduct')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {reports.byProduct.length === 0 ? (
            <EmptyState title={t('common.empty')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.product')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('common.quantity')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('dashboard.revenue')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('report.grossProfit')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reports.byProduct.map((row) => (
                    <tr key={row.productId}>
                      <td className="px-4 py-2.5 font-medium">{row.name}</td>
                      <td className="px-4 py-2.5 text-right tnum">{row.quantity}</td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={row.revenueP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={row.profitP} locale={locale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('report.salesByCategory')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {reports.byCategory.length === 0 ? (
            <EmptyState title={t('common.empty')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.category')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('dashboard.revenue')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('report.grossProfit')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reports.byCategory.map((row) => (
                    <tr key={row.categoryName}>
                      <td className="px-4 py-2.5 font-medium">{row.categoryName}</td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={row.revenueP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={row.profitP} locale={locale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('report.inventoryValuation')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {reports.inventory.length === 0 ? (
            <EmptyState title={t('common.empty')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.product')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('inventory.onHand')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('common.cost')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('inventory.value')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reports.inventory.map((row) => (
                    <tr key={row.productId}>
                      <td className="px-4 py-2.5 font-medium">{row.name}</td>
                      <td className="px-4 py-2.5 text-right tnum">{row.quantity}</td>
                      <td className="px-4 py-2.5 text-right tnum text-muted">
                        <MoneyText poisha={row.wacP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={row.valueP} locale={locale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border font-medium">
                    <td className="px-4 py-2.5" colSpan={3}>
                      {t('common.total')}
                    </td>
                    <td className="px-4 py-2.5 text-right tnum">
                      <MoneyText poisha={reports.inventoryValueP} locale={locale} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              {t('report.receivables')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {reports.receivables.rows.length === 0 ? (
              <EmptyState title={t('common.empty')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.customer')}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                        {t('common.outstanding')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('customer.overdue')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reports.receivables.rows.map((row) => (
                      <tr key={row.customerId}>
                        <td className="px-4 py-2.5 font-medium">{row.customerName}</td>
                        <td className="px-4 py-2.5 text-right tnum">
                          <MoneyText poisha={row.outstandingP} locale={locale} />
                        </td>
                        <td className="px-4 py-2.5 tnum text-muted">
                          {row.bucket === 'CURRENT'
                            ? 'â€”'
                            : `${row.daysOverdue} ${t('common.date')}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">
              {t('report.payables')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {reports.payables.rows.length === 0 ? (
              <EmptyState title={t('common.empty')} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.supplier')}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                        {t('common.outstanding')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('customer.overdue')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reports.payables.rows.map((row) => (
                      <tr key={row.supplierId}>
                        <td className="px-4 py-2.5 font-medium">{row.supplierName}</td>
                        <td className="px-4 py-2.5 text-right tnum">
                          <MoneyText poisha={row.outstandingP} locale={locale} />
                        </td>
                        <td className="px-4 py-2.5 tnum text-muted">
                          {row.bucket === 'CURRENT'
                            ? 'â€”'
                            : `${row.daysOverdue} ${t('common.date')}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}