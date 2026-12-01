import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { listCustomerAccounts } from '@/modules/customers/service';
import { getReceivablesAging } from '@/modules/customers/aging';
import { getCashAccounts } from '@/modules/payments/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { NewCustomerButton } from '@/components/customers/new-customer-button';
import { RecordCustomerPaymentButton } from '@/components/customers/record-payment-button';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Customer khata (plan Â§5.2, screen 16).
 *
 * The outstanding column shows the balance from the ledger; the aging column
 * shows how late it is, so an overdue customer is visible without opening the
 * record.
 */
export default async function CustomersPage() {
  await connection();

  const context = await requirePageContext('CUSTOMER_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [customers, aging, accounts, branches] = await Promise.all([
    listCustomerAccounts(context),
    getReceivablesAging(context),
    getCashAccounts(context),
    branchRepository.list(context),
  ]);

  const agingByCustomer = new Map(
    aging.rows.map((row) => [row.customerId, row]),
  );

  const branchId = String(branches[0]?._id ?? '');
  const accountOptions = accounts.map((account) => ({
    id: String(account._id),
    name: account.name,
    type: account.type,
  }));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('customer.title')}
        actions={<NewCustomerButton label={t('customer.new')} />}
      />

      {customers.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.name')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.phone')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.outstanding')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('customer.overdue')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customers.map((customer) => {
                    const customerId = String(customer._id);
                    const row = agingByCustomer.get(customerId);
                    const isOverdue = row !== undefined && row.bucket !== 'CURRENT';

                    return (
                      <tr key={customerId}>
                        <td className="px-4 py-2.5 font-medium">{customer.name}</td>
                        <td className="px-4 py-2.5 tnum text-muted">
                          {customer.phone ?? 'â€”'}
                        </td>
                        <td className="px-4 py-2.5 tnum">
                          <MoneyText poisha={customer.balanceP} locale={locale} />
                        </td>
                        <td className="px-4 py-2.5">
                          {isOverdue && row ? (
                            <span className="flex flex-col gap-0.5">
                              <Badge variant="destructive">{t('customer.overdue')}</Badge>
                              <span className="text-xs text-muted">
                                {row.daysOverdue} {t('common.date')}
                              </span>
                            </span>
                          ) : row ? (
                            <span className="text-xs text-muted">
                              <DateText value={row.dueDate ?? new Date()} locale={locale} />
                            </span>
                          ) : (
                            <span className="text-muted">â€”</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={customer.status === 'ACTIVE' ? 'success' : 'default'}>
                            {customer.status === 'ACTIVE'
                              ? t('common.active')
                              : t('status.BLOCKED')}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          {customer.balanceP > 0 && branchId && accountOptions.length > 0 ? (
                            <RecordCustomerPaymentButton
                              customerId={customerId}
                              customerName={customer.name}
                              outstandingP={customer.balanceP}
                              branchId={branchId}
                              accounts={accountOptions}
                              label={t('customer.recordPayment')}
                              saveLabel={t('common.save')}
                              cancelLabel={t('common.cancel')}
                              amountLabel={t('customer.paymentAmount')}
                              accountLabel={t('payment.accountName')}
                              methodLabel={t('pos.paymentMethod')}
                              referenceLabel={t('pos.referenceNo')}
                              noteLabel={t('common.note')}
                            />
                          ) : (
                            <span className="text-muted">â€”</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}