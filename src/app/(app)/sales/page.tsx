import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { saleRepository } from '@/db/repositories/sale.repository';
import { VoidSaleButton } from '@/components/sales/void-sale-button';
import { SaleReturnButton } from '@/components/sales/sale-return-button';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Sales history (plan Â§5.2, screen 12).
 *
 * A sale is never deleted from this list â€” a voided sale stays visible with
 * its status, so the history of the shop is complete (plan R10).
 */
export default async function SalesPage() {
  await connection();

  const context = await requirePageContext('SALE_VIEW_OWN');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const sales = await saleRepository.list(context);

  const totalP = sales
    .filter((sale) => sale.status !== 'VOIDED')
    .reduce((sum, sale) => sum + sale.totals.totalP, 0);

  const dueP = sales
    .filter((sale) => sale.status !== 'VOIDED')
    .reduce((sum, sale) => sum + sale.dueP, 0);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader title={t('nav.sales')} />

      {sales.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  {t('common.total')}
                </p>
                <p className="mt-1.5 text-2xl font-semibold tnum">
                  <MoneyText poisha={totalP} locale={locale} />
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  {t('common.due')}
                </p>
                <p className="mt-1.5 text-2xl font-semibold tnum text-destructive">
                  <MoneyText poisha={dueP} locale={locale} />
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('purchase.orderNumber')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.date')}
                      </th>
                      <th scope="col" className="px-4 py-2 font-medium text-muted">
                        {t('common.customer')}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                        {t('common.total')}
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                        {t('common.due')}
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
                    {sales.map((sale) => {
                      const saleId = String(sale._id);
                      const isVoided = sale.status === 'VOIDED';

                      return (
                        <tr key={saleId}>
                          <td className="px-4 py-2.5 font-medium tnum">
                            {sale.invoiceNumber}
                          </td>
                          <td className="px-4 py-2.5 tnum text-muted">
                            <DateText
                              value={sale.createdAt}
                              locale={locale}
                              withTime
                            />
                          </td>
                          <td className="px-4 py-2.5 text-muted">
                            {sale.customerNameSnapshot ?? 'â€”'}
                          </td>
                          <td className="px-4 py-2.5 text-right tnum">
                            <MoneyText
                              poisha={sale.totals.totalP}
                              locale={locale}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right tnum text-muted">
                            {sale.dueP > 0 ? (
                              <MoneyText poisha={sale.dueP} locale={locale} />
                            ) : (
                              'â€”'
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge
                              variant={
                                isVoided
                                  ? 'destructive'
                                  : sale.dueP > 0
                                    ? 'warning'
                                    : 'success'
                              }
                            >
                              {isVoided
                                ? t('status.VOIDED')
                                : sale.dueP > 0
                                  ? t('status.PARTIALLY_PAID')
                                  : t('status.COMPLETED')}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            {isVoided ? (
                              <span className="text-muted">â€”</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                <SaleReturnButton
                                  saleId={saleId}
                                  invoiceNumber={sale.invoiceNumber}
                                  lines={sale.items.map((item) => ({
                                    productId: String(item.productId),
                                    name: item.name,
                                    quantity: item.quantity,
                                    returnedQuantity: item.returnedQuantity,
                                    unit: item.unit,
                                  }))}
                                  label={t('purchase.returnGoods')}
                                  title={t('purchase.returnGoods')}
                                  quantityLabel={t('common.quantity')}
                                  reasonLabel={t('common.reason')}
                                  methodLabel={t('pos.paymentMethod')}
                                  saveLabel={t('common.save')}
                                  cancelLabel={t('common.cancel')}
                                />
                                <VoidSaleButton
                                  saleId={saleId}
                                  invoiceNumber={sale.invoiceNumber}
                                  label={t('expense.void')}
                                  title={t('expense.void')}
                                  reasonLabel={t('common.reason')}
                                  saveLabel={t('common.confirm')}
                                  cancelLabel={t('common.cancel')}
                                />
                              </div>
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
        </>
      )}
    </div>
  );
}