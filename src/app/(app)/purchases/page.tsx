import { PageHeader, EmptyState, MoneyText, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { listPurchaseOrders } from '@/modules/purchases/service';
import { listSuppliers } from '@/modules/suppliers/ledger';
import { productRepository } from '@/db/repositories/product.repository';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';
import {
  NewPurchaseButton,
  type PurchaseBranchOption,
  type PurchaseProductOption,
  type PurchaseSupplierOption,
} from '@/components/purchases/new-purchase-button';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/** The label for each purchase status (plan Â§9). */
const PURCHASE_STATUS_LABEL = {
  DRAFT: 'purchase.status.draft',
  PARTIAL: 'purchase.status.partial',
  RECEIVED: 'purchase.status.received',
  CANCELLED: 'purchase.status.cancelled',
} as const;

/**
 * Purchase order list (plan Â§5.2, screen 17).
 *
 * The expected-vs-received columns make a partial receipt visible without
 * opening the order.
 */
export default async function PurchasesPage() {
  await connection();

  const context = await requirePageContext('PURCHASE_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [purchases, suppliers, products, branches] = await Promise.all([
    listPurchaseOrders(context),
    listSuppliers(context),
    productRepository.list(context, { status: 'ACTIVE' }),
    branchRepository.list(context),
  ]);

  const supplierOptions: PurchaseSupplierOption[] = suppliers.map((supplier) => ({
    id: String(supplier._id),
    name: supplier.name,
  }));

  const productOptions: PurchaseProductOption[] = products.map((product) => ({
    id: String(product._id),
    name: product.name,
    sku: product.sku,
    costPriceP: product.costPriceP,
  }));

  const branchOptions: PurchaseBranchOption[] = branches.map((branch) => ({
    id: String(branch._id),
    name: branch.name,
  }));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('purchase.title')}
        actions={
          <NewPurchaseButton
            label={t('purchase.new')}
            products={productOptions}
            branches={branchOptions}
            suppliers={supplierOptions}
          />
        }
      />

      {purchases.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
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
                      {t('common.supplier')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.total')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.due')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.date')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {purchases.map((purchase) => (
                    <tr key={String(purchase._id)}>
                      <td className="px-4 py-2.5 font-medium tnum">
                        {purchase.purchaseOrderNumber}
                      </td>
                      <td className="px-4 py-2.5">
                        {purchase.supplierNameSnapshot}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={
                            purchase.status === 'RECEIVED'
                              ? 'success'
                              : purchase.status === 'PARTIAL'
                                ? 'warning'
                                : purchase.status === 'CANCELLED'
                                  ? 'destructive'
                                  : 'default'
                          }
                        >
                          {t(PURCHASE_STATUS_LABEL[purchase.status])}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 tnum">
                        <MoneyText
                          poisha={purchase.totals.totalP}
                          locale={locale}
                        />
                      </td>
                      <td className="px-4 py-2.5 tnum">
                        <MoneyText poisha={purchase.dueP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 tnum text-muted">
                        <DateText value={purchase.createdAt} locale={locale} />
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