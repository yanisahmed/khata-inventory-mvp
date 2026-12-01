import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { listSuppliers } from '@/modules/suppliers/ledger';
import { getPayablesAging } from '@/modules/suppliers/aging';
import { NewSupplierButton } from '@/components/suppliers/new-supplier-button';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Supplier list (plan Â§5.2, screen 15).
 *
 * The payable column shows the outstanding balance from the ledger; the aging
 * column shows how late it is, so an overdue supplier is visible without
 * opening the record.
 */
export default async function SuppliersPage() {
  await connection();

  const context = await requirePageContext('SUPPLIER_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [suppliers, aging] = await Promise.all([
    listSuppliers(context),
    getPayablesAging(context),
  ]);

  const agingBySupplier = new Map(
    aging.rows.map((row) => [row.supplierId, row]),
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('supplier.title')}
        actions={<NewSupplierButton label={t('supplier.new')} />}
      />

      {suppliers.length === 0 ? (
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
                      {t('supplier.payable')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('customer.overdue')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {suppliers.map((supplier) => {
                    const row = agingBySupplier.get(String(supplier._id));
                    const isOverdue =
                      row !== undefined && row.bucket !== 'CURRENT';

                    return (
                      <tr key={String(supplier._id)}>
                        <td className="px-4 py-2.5 font-medium">
                          {supplier.name}
                        </td>
                        <td className="px-4 py-2.5 tnum text-muted">
                          {supplier.phone ?? 'â€”'}
                        </td>
                        <td className="px-4 py-2.5 tnum">
                          <MoneyText
                            poisha={supplier.balanceP}
                            locale={locale}
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          {isOverdue && row ? (
                            <span className="flex flex-col gap-0.5">
                              <Badge variant="destructive">
                                {t('customer.overdue')}
                              </Badge>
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
                          <Badge variant={supplier.status === 'ACTIVE' ? 'success' : 'default'}>
                            {supplier.status === 'ACTIVE'
                              ? t('common.active')
                              : t('status.BLOCKED')}
                          </Badge>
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