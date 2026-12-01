import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { getExpenses, getExpenseTotals } from '@/modules/expenses/service';
import { getCashAccounts } from '@/modules/payments/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';
import {
  NewExpenseButton,
  type ExpenseCashAccountOption,
} from '@/components/expenses/new-expense-button';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/** The label for each expense category (plan Â§9). */
const CATEGORY_LABEL = {
  RENT: 'à¦­à¦¾à¦¡à¦¼à¦¾',
  SALARY: 'à¦¬à§‡à¦¤à¦¨',
  UTILITIES: 'à¦‡à¦‰à¦Ÿà¦¿à¦²à¦¿à¦Ÿà¦¿',
  TRANSPORT: 'à¦ªà¦°à¦¿à¦¬à¦¹à¦¨',
  PACKAGING: 'à¦ªà§à¦¯à¦¾à¦•à§‡à¦œà¦¿à¦‚',
  MARKETING: 'à¦®à¦¾à¦°à§à¦•à§‡à¦Ÿà¦¿à¦‚',
  MAINTENANCE: 'à¦°à¦•à§à¦·à¦£à¦¾à¦¬à§‡à¦•à§à¦·à¦£',
  TAX: 'à¦•à¦°',
  OTHER: 'à¦…à¦¨à§à¦¯à¦¾à¦¨à§à¦¯',
} as const;

/**
 * Expenses (plan Â§5.2, screen 21).
 *
 * Operating and other expenses are kept apart so the owner can see how much
 * of the profit the shop's running costs take.
 */
export default async function ExpensesPage() {
  await connection();

  const context = await requirePageContext('EXPENSE_CREATE');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [expenses, totals, accounts, branches] = await Promise.all([
    getExpenses(context),
    getExpenseTotals(context, {}),
    getCashAccounts(context),
    branchRepository.list(context),
  ]);

  const branchId = branches[0] ? String(branches[0]._id) : '';

  const cashAccountOptions: ExpenseCashAccountOption[] = accounts.map(
    (account) => ({
      id: String(account._id),
      name: account.name,
    }),
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('expense.title')}
        actions={
          <NewExpenseButton
            label={t('expense.new')}
            branchId={branchId}
            cashAccounts={cashAccountOptions}
          />
        }
      />

      <section className="grid gap-3 sm:grid-cols-2">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              {t('expense.classification.operating')}
            </p>
            <p className="mt-1.5 text-2xl font-semibold tnum">
              <MoneyText poisha={totals.operatingP} locale={locale} />
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              {t('expense.classification.other')}
            </p>
            <p className="mt-1.5 text-2xl font-semibold tnum">
              <MoneyText poisha={totals.otherP} locale={locale} />
            </p>
          </CardContent>
        </Card>
      </section>

      {expenses.length === 0 ? (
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
                      {t('expense.category')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('expense.vendor')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('expense.classification')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('common.amount')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {expenses.map((expense) => (
                    <tr key={String(expense._id)}>
                      <td className="px-4 py-2.5 tnum text-muted">
                        <DateText value={expense.occurredAt} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        {CATEGORY_LABEL[expense.category]}
                      </td>
                      <td className="px-4 py-2.5 text-muted">
                        {expense.vendor ?? 'â€”'}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={
                            expense.classification === 'OPERATING'
                              ? 'warning'
                              : 'default'
                          }
                        >
                          {expense.classification === 'OPERATING'
                            ? t('expense.classification.operating')
                            : t('expense.classification.other')}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={expense.amountP} locale={locale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}