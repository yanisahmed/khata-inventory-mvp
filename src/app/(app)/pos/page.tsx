import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requirePageContext } from '@/modules/auth/session';
import { branchRepository } from '@/db/repositories/business.repository';
import { loadPosCatalogue } from '@/modules/pos/catalogue';
import { createSaleAction } from '@/modules/pos/actions';
import { PosScreen } from '@/components/pos/pos-screen';
import { createTranslator, localeFromCookie } from '@/i18n';
import type { Locale } from '@/types/domain';
import { connection } from 'next/server';
/**
 * This route needs the session and the database at request time, so it is
 * rendered on demand rather than prerendered.
 */
export const instant = false;

/**
 * POS route (plan Â§5.2).
 *
 * The POS is a full-height two-column screen: the product grid on the left,
 * the cart on the right. Everything the screen needs is loaded server-side so
 * the checkout path has no client-side fetch waterfall.
 */
export default async function PosPage() {
  await connection();

  const context = await requirePageContext('SALE_CREATE');

  const cookieStore = await cookies();
  const locale: Locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const branches = await branchRepository.list(context);
  const activeBranchId =
    branches.find(
      (branch) => String(branch._id) === cookieStore.get('kd_branch')?.value,
    )?._id ?? branches[0]?._id;

  if (!activeBranchId) {
    redirect('/settings/branches');
  }

  const catalogue = await loadPosCatalogue(context, String(activeBranchId));

  return (
    <PosScreen
      catalogue={catalogue}
      branchId={String(activeBranchId)}
      locale={locale}
      labels={{
        search: t('pos.searchProducts'),
        cart: t('pos.cart'),
        cartEmpty: t('pos.cartEmpty'),
        cartEmptyHint: t('pos.cartEmptyHint'),
        addToCart: t('pos.addToCart'),
        removeItem: t('pos.removeItem'),
        clearCart: t('pos.clearCart'),
        billDiscount: t('pos.billDiscount'),
        taxRate: t('pos.taxRate'),
        charge: t('pos.charge'),
        paymentMethod: t('pos.paymentMethod'),
        splitPayment: t('pos.splitPayment'),
        addPayment: t('pos.addPayment'),
        cash: t('pos.cash'),
        bank: t('pos.bank'),
        mfs: t('pos.mfs'),
        referenceNo: t('pos.referenceNo'),
        creditSale: t('pos.creditSale'),
        selectCustomer: t('pos.selectCustomer'),
        dueDate: t('pos.dueDate'),
        downPayment: t('pos.downPayment'),
        amountDue: t('pos.amountDue'),
        creditLimitWarning: t('pos.creditLimitWarning'),
        saleComplete: t('pos.saleComplete'),
        printReceipt: t('pos.printReceipt'),
        newSale: t('pos.newSale'),
        outOfStock: t('pos.outOfStock'),
        subtotal: t('common.subtotal'),
        discount: t('common.discount'),
        tax: t('common.tax'),
        total: t('common.total'),
        allCategories: t('common.all'),
        cancel: t('common.cancel'),
        confirm: t('common.confirm'),
        balanceToPay: t('pos.balanceToPay'),
        overpaid: t('pos.overpaid'),
        noProducts: t('pos.noProducts'),
        receiptNumber: t('pos.receiptNumber'),
      }}
      createSale={createSaleAction}
    />
  );
}