import { PageHeader, EmptyState, MoneyText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { productRepository, categoryRepository } from '@/db/repositories/product.repository';
import { NewProductButton } from '@/components/products/new-product-button';
import { connection } from 'next/server';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Product list (plan Â§5.2, screen 13).
 *
 * The cost price is shown alongside the selling price so the owner can see the
 * margin on a product without opening a record.
 */
export default async function ProductsPage() {
  await connection();

  const context = await requirePageContext('PRODUCT_VIEW');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [products, categories] = await Promise.all([
    productRepository.list(context, { includeDeleted: true }),
    categoryRepository.list(context),
  ]);

  const categoryNameById = new Map(
    categories.map((category) => [String(category._id), category.name]),
  );

  const categoryOptions = categories.map((category) => ({
    id: String(category._id),
    name: category.name,
  }));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('product.title')}
        actions={<NewProductButton label={t('product.new')} categories={categoryOptions} />}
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
                      {t('common.name')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.sku')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.category')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('common.cost')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium text-muted">
                      {t('product.sellingPrice')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {products.map((product) => (
                    <tr key={String(product._id)}>
                      <td className="px-4 py-2.5 font-medium">
                        {product.name}
                        {product.variantLabel ? (
                          <span className="ml-1 text-xs text-muted">
                            ({product.variantLabel})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 tnum text-muted">
                        {product.sku ?? 'â€”'}
                      </td>
                      <td className="px-4 py-2.5 text-muted">
                        {product.categoryId
                          ? (categoryNameById.get(String(product.categoryId)) ?? 'â€”')
                          : 'â€”'}
                      </td>
                      <td className="px-4 py-2.5 text-right tnum text-muted">
                        <MoneyText poisha={product.costPriceP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5 text-right tnum">
                        <MoneyText poisha={product.sellingPriceP} locale={locale} />
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={product.status === 'ACTIVE' ? 'success' : 'default'}
                        >
                          {product.status === 'ACTIVE'
                            ? t('common.active')
                            : t('common.archived')}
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
    </div>
  );
}