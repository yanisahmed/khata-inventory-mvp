import { PageHeader, EmptyState, MoneyText } from '@/components/shared/display';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import {
  getCashAccounts,
  getCashDaySummary,
  getReconciliationHistory,
  today,
} from '@/modules/payments/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';
import {
  ReconcileCashDayForm,
  type ReconcileAccountOption,
} from '@/components/payments/reconcile-form';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Daily cash reconciliation (plan Â§5.2, screen 20, US-11).
 *
 * The expected closing balance is derived from the cashbook, so the counted
 * cash can be compared with what the books say should be in the drawer.
 */
export default async function ReconcilePage() {
  await connection();

  const context = await requirePageContext('CASH_RECONCILE');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const day = today();

  const [accounts, branches] = await Promise.all([
    getCashAccounts(context),
    branchRepository.list(context),
  ]);

  const branchId = branches[0] ? String(branches[0]._id) : '';

  const summaries = await Promise.all(
    accounts.map((account) =>
      getCashDaySummary(context, String(account._id), day),
    ),
  );

  const history = branchId
    ? await getReconciliationHistory(context, branchId)
    : [];

  const accountOptions: ReconcileAccountOption[] = accounts.map((account) => ({
    id: String(account._id),
    name: account.name,
  }));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('payment.reconcileTitle')}
        description={day}
      />

      {branchId && accountOptions.length > 0 ? (
        <ReconcileCashDayForm
          branchId={branchId}
          date={day}
          accounts={accountOptions}
        />
      ) : null}

      {summaries.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {summaries.map((summary) => (
            <Card key={summary.cashAccountId}>
              <CardHeader className="pb-0">
                <CardTitle className="text-sm font-medium">
                  {summary.cashAccountName}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">{t('payment.opening')}</span>
                  <MoneyText poisha={summary.openingP} locale={locale} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">{t('payment.cashIn')}</span>
                  <MoneyText poisha={summary.cashInP} locale={locale} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">{t('payment.cashOut')}</span>
                  <MoneyText poisha={summary.cashOutP} locale={locale} />
                </div>
                <div className="flex justify-between border-t border-border pt-1">
                  <span className="font-medium">
                    {t('payment.expectedClosing')}
                  </span>
                  <MoneyText
                    poisha={summary.expectedClosingP}
                    locale={locale}
                    className="font-medium"
                  />
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-muted">{t('payment.counted')}</span>
                  {summary.isClosed ? (
                    <span className="flex items-center gap-2">
                      <MoneyText poisha={summary.countedP ?? 0} locale={locale} />
                      <Badge
                        variant={
                          (summary.varianceP ?? 0) === 0 ? 'success' : 'destructive'
                        }
                      >
                        {t('payment.variance')}: {summary.varianceP ?? 0}
                      </Badge>
                    </span>
                  ) : (
                    <Badge variant="warning">{t('common.status')}</Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
          {t('payment.reconcile')}
        </h2>
        {history.length === 0 ? (
          <EmptyState title={t('common.empty')} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.date')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('payment.expectedClosing')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('payment.counted')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('payment.variance')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {history.map((record) => (
                      <tr key={String(record._id)}>
                        <td className="px-4 py-2.5 tnum">{record.date}</td>
                        <td className="px-4 py-2.5 tnum">
                          <MoneyText
                            poisha={record.expectedClosingP}
                            locale={locale}
                          />
                        </td>
                        <td className="px-4 py-2.5 tnum">
                          <MoneyText poisha={record.countedP} locale={locale} />
                        </td>
                        <td className="px-4 py-2.5 tnum">
                          <Badge
                            variant={record.varianceP === 0 ? 'success' : 'destructive'}
                          >
                            {record.varianceP}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}