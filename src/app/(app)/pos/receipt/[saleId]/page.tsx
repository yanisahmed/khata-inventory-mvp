import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { requirePageContext } from '@/modules/auth/session';
import { saleRepository } from '@/db/repositories/sale.repository';
import { BusinessModel } from '@/db/models/business.model';
import { BranchModel } from '@/db/models/branch.model';
import { CashAccountModel } from '@/db/models/cash-account.model';
import { createTranslator, localeFromCookie } from '@/i18n';
import { PrintButton } from '@/components/pos/print-button';
import { formatPoisha } from '@/modules/common/money';
import { formatDateTime } from '@/modules/common/dates';
import { formatQuantity } from '@/modules/common/quantity';
import type { Locale } from '@/types/domain';
import { connection } from 'next/server';
/**
 * This route needs the session and the database at request time, so it is
 * rendered on demand rather than prerendered.
 */
export const instant = false;

/**
 * Printable sale receipt (plan Â§5.2 route 5, US-01 AC-6).
 *
 * The receipt prints the stored totals â€” it never recomputes them â€” so the
 * printed figures always match the recorded sale.
 */
export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ saleId: string }>;
}) {
  await connection();

  const context = await requirePageContext('SALE_VIEW_OWN');
  const { saleId } = await params;

  const cookieStore = await cookies();
  const locale: Locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const sale = await saleRepository.findById(context, saleId);

  if (!sale) {
    notFound();
  }

  const [business, branch, payments] = await Promise.all([
    BusinessModel.findById(context.businessId).lean().exec(),
    BranchModel.findById(sale.branchId).lean().exec(),
    saleRepository.paymentsFor(context, String(sale._id)),
  ]);

  const accountNames = new Map<string, string>();
  if (payments.length > 0) {
    const accounts = await CashAccountModel.find({
      _id: { $in: payments.map((payment) => payment.cashAccountId) },
    })
      .select('name')
      .lean()
      .exec();
    for (const account of accounts) {
      accountNames.set(String(account._id), account.name);
    }
  }

  const money = (poisha: number) => formatPoisha(poisha, locale);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3 print:max-w-none">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <h1 className="text-lg font-semibold">{t('pos.receiptNumber')}</h1>
        <PrintButton label={t('pos.printReceipt')} />
      </div>

      <article className="rounded-[var(--radius)] border border-border bg-surface p-4 text-sm print:border-0 print:p-0">
        <header className="border-b border-border pb-3 text-center">
          <h2 className="text-base font-semibold">
            {business?.name ?? t('common.appName')}
          </h2>
          {business?.addressLine ? (
            <p className="text-xs text-muted">{business.addressLine}</p>
          ) : null}
          {business?.phone ? (
            <p className="text-xs text-muted tnum">{business.phone}</p>
          ) : null}
        </header>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-border py-3 text-xs">
          <div className="flex gap-1">
            <dt className="text-muted">{t('pos.receiptNumber')}:</dt>
            <dd className="tnum">{sale.invoiceNumber}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted">{t('common.date')}:</dt>
            <dd className="tnum">{formatDateTime(sale.createdAt, locale)}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted">{t('common.branch')}:</dt>
            <dd>{branch?.name ?? 'â€”'}</dd>
          </div>
          {sale.customerNameSnapshot ? (
            <div className="flex gap-1">
              <dt className="text-muted">{t('common.customer')}:</dt>
              <dd>{sale.customerNameSnapshot}</dd>
            </div>
          ) : null}
        </dl>

        <table className="w-full border-collapse py-3 text-xs">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="py-1.5 font-medium">{t('common.product')}</th>
              <th className="py-1.5 text-right font-medium">
                {t('common.quantity')}
              </th>
              <th className="py-1.5 text-right font-medium">{t('common.price')}</th>
              <th className="py-1.5 text-right font-medium">{t('common.total')}</th>
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item, index) => (
              <tr key={`${String(item.productId)}-${index}`} className="border-b border-border/50">
                <td className="py-1.5 pr-2">{item.name}</td>
                <td className="py-1.5 text-right tnum">
                  {formatQuantity(item.quantity, locale)}
                </td>
                <td className="py-1.5 text-right tnum">{money(item.unitPriceP)}</td>
                <td className="py-1.5 text-right tnum">{money(item.lineTotalP)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="space-y-1 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <dt className="text-muted">{t('common.subtotal')}</dt>
            <dd className="tnum">{money(sale.totals.subtotalP)}</dd>
          </div>
          {sale.totals.discountP > 0 ? (
            <div className="flex items-center justify-between">
              <dt className="text-muted">{t('common.discount')}</dt>
              <dd className="tnum">âˆ’{money(sale.totals.discountP)}</dd>
            </div>
          ) : null}
          {sale.totals.taxP > 0 ? (
            <div className="flex items-center justify-between">
              <dt className="text-muted">{t('common.tax')}</dt>
              <dd className="tnum">{money(sale.totals.taxP)}</dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-border pt-1.5 text-base font-semibold">
            <dt>{t('common.total')}</dt>
            <dd className="tnum">{money(sale.totals.totalP)}</dd>
          </div>
        </dl>

        <section className="mt-3 border-t border-border pt-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
            {t('pos.paymentMethod')}
          </h3>
          <ul className="space-y-1 text-xs">
            {payments.map((payment) => (
              <li key={String(payment._id)} className="flex items-center justify-between">
                <span>
                  {payment.method === 'CASH'
                    ? t('pos.cash')
                    : payment.method === 'BANK'
                      ? t('pos.bank')
                      : t('pos.mfs')}
                  {payment.provider ? ` Â· ${payment.provider}` : ''}
                  {payment.referenceNo ? ` Â· ${payment.referenceNo}` : ''}
                  {accountNames.get(String(payment.cashAccountId))
                    ? ` Â· ${accountNames.get(String(payment.cashAccountId))}`
                    : ''}
                </span>
                <span className="tnum">{money(payment.amountP)}</span>
              </li>
            ))}
          </ul>

          {sale.dueP > 0 ? (
            <p className="mt-2 rounded-[var(--radius)] bg-accent-soft px-2 py-1 text-xs font-medium text-accent">
              {t('pos.amountDue')}: {money(sale.dueP)}
              {sale.dueDate ? ` Â· ${t('pos.dueDate')}: ${formatDateTime(sale.dueDate, locale)}` : ''}
            </p>
          ) : null}
        </section>

        <footer className="mt-4 border-t border-border pt-3 text-center text-xs text-muted">
          <p>{t('common.appName')}</p>
        </footer>
      </article>
    </div>
  );
}