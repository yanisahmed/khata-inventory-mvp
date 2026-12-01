import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { getCashAccounts, getCashbook } from '@/modules/payments/service';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Cashbook (plan Â§5.2, screen 19).
 *
 * The account balances and the running list of cash movements are shown
 * together, so the owner can see the position and what produced it.
 */
export default async function PaymentsPage() {
  await connection();

  const context = await requirePageContext('SALE_CREATE');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [accounts, payments] = await Promise.all([
    getCashAccounts(context),
    getCashbook(context),
  ]);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title={t('payment.title')} />

      <section aria-label={t('payment.accounts')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {accounts.map((account) => (
            <Card key={String(account._id)}>
              <CardHeader className="pb-0">
                <CardTitle className="text-sm font-medium">{account.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xl font-semibold tnum">
                  <MoneyText poisha={account.balanceP} locale={locale} />
                </p>
                <p className="text-xs text-muted">{account.type}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
          {t('payment.cashIn')} / {t('payment.cashOut')}
        </h2>

        {payments.length === 0 ? (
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
                        {t('payment.accountType')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.note')}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                        {t('common.amount')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {payments.map((payment) => (
                      <tr key={String(payment._id)}>
                        <td className="px-4 py-2.5 tnum text-muted">
                          <DateText
                            value={payment.occurredAt}
                            locale={locale}
                            withTime
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          {payment.direction === 'IN'
                            ? t('payment.cashIn')
                            : t('payment.cashOut')}
                          {' Â· '}
                          {payment.method}
                        </td>
                        <td className="px-4 py-2.5 text-muted">
                          {payment.note ?? 'â€”'}
                        </td>
                        <td
                          className={
                            payment.direction === 'IN'
                              ? 'px-4 py-2.5 text-right tnum text-success'
                              : 'px-4 py-2.5 text-right tnum text-destructive'
                          }
                        >
                          <MoneyText
                            poisha={payment.amountP}
                            locale={locale}
                            signed
                          />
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