import { PageHeader, EmptyState, MoneyText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { productRepository } from '@/db/repositories/product.repository';
import { listLowStock } from '@/modules/inventory/adjustments';
import { branchRepository } from '@/db/repositories/business.repository';
import { AdjustStockButton } from '@/components/inventory/adjust-stock-button';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Inventory (plan Â§5.2, screen 14).
 *
 * The on-hand quantity comes from the inventory balances, which are the cache
 * of the stock ledger â€” the same figures the adjustment form changes.
 */
export default async function InventoryPage() {
  await connection();

  const context = await requirePageContext('STOCK_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const branches = await branchRepository.list(context);
  const branchId = String(branches[0]?._id ?? '');

  const [products, lowStock] = await Promise.all([
    branchId
      ? productRepository.listWithStock(context, branchId, { status: 'ACTIVE' })
      : Promise.resolve([]),
    branchId ? listLowStock(context, branchId) : Promise.resolve([]),
  ]);

  const lowStockIds = new Set(lowStock.map((item) => item.productId));

  const adjustableProducts = products.map((product) => ({
    id: String(product._id),
    name: product.name,
    quantity: product.stockQuantity,
    unit: product.unit,
  }));

  const totalValueP = products.reduce(
    (sum, product) => sum + product.stockValueP,
    0,
  );

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('inventory.title')}
        actions={
          branchId ? (
            <AdjustStockButton
              branchId={branchId}
              products={adjustableProducts}
              label={t('inventory.adjust')}
              title={t('inventory.adjustTitle')}
              quantityLabel={t('inventory.adjustQuantity')}
              reasonLabel={t('inventory.adjustReason')}
              noteLabel={t('common.note')}
              saveLabel={t('common.save')}
              cancelLabel={t('common.cancel')}
            />
          ) : undefined
        }
      />

      {products.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.product')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.sku')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('inventory.onHand')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('product.minStock')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('inventory.value')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {products.map((product) => {
                    const isLow = lowStockIds.has(String(product._id));

                    return (
                      <tr key={String(product._id)}>
                        <td className="px-4 py-2.5 font-medium">{product.name}</td>
                        <td className="px-4 py-2.5 tnum text-muted">
                          {product.sku ?? 'â€”'}
                        </td>
                        <td className="px-4 py-2.5 text-right tnum">
                          {product.stockQuantity} {product.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right tnum text-muted">
                          {product.minStock}
                        </td>
                        <td className="px-4 py-2.5 text-right tnum">
                          <MoneyText poisha={product.stockValueP} locale={locale} />
                        </td>
                        <td className="px-4 py-2.5">
                          {isLow ? (
                            <Badge variant="destructive">{t('inventory.lowStock')}</Badge>
                          ) : (
                            <Badge variant="success">{t('common.active')}</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border font-medium">
                    <td className="px-4 py-2.5" colSpan={4}>
                      {t('common.total')}
                    </td>
                    <td className="px-4 py-2.5 text-right tnum">
                      <MoneyText poisha={totalValueP} locale={locale} />
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}