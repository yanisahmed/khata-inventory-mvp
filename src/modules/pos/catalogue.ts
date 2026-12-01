import { connectToDatabase } from '@/db/client';
import { productRepository, categoryRepository } from '@/db/repositories/product.repository';
import { customerRepository } from '@/db/repositories/customer.repository';
import { cashAccountRepository } from '@/db/repositories/business.repository';
import type { AppContext } from '@/types/domain';
import type { CartProduct } from './cart';

/**
 * POS catalogue loading (plan §5.2, §10.2).
 *
 * Everything the POS screen needs is loaded server-side and passed to the
 * client component as plain serialisable data — no client-side fetch
 * waterfall on the critical checkout path.
 */

export interface PosCategory {
  id: string;
  name: string;
}

export interface PosCashAccount {
  id: string;
  name: string;
  type: 'CASH' | 'BANK' | 'MFS';
  provider?: 'BKASH' | 'NAGAD' | 'ROCKET' | 'OTHER';
  balanceP: number;
}

export interface PosCustomer {
  id: string;
  name: string;
  phone?: string;
  /** Outstanding balance in poisha. */
  balanceP: number;
  creditLimitP: number | null;
}

export interface PosCatalogue {
  products: CartProduct[];
  categories: PosCategory[];
  cashAccounts: PosCashAccount[];
  customers: PosCustomer[];
  /** The business tax rate in basis points. */
  taxRateBps: number;
  /** When false, a credit sale that exceeds the limit is blocked. */
  creditLimitEnabled: boolean;
}

export async function loadPosCatalogue(
  context: AppContext,
  branchId: string,
): Promise<PosCatalogue> {
  await connectToDatabase();

  const [products, categories, accounts, customers, business] = await Promise.all([
    productRepository.listWithStock(context, branchId, { status: 'ACTIVE' }),
    categoryRepository.list(context),
    cashAccountRepository.list(context),
    customerRepository.list(context, { status: 'ACTIVE' }),
    import('@/db/models/business.model').then(({ BusinessModel }) =>
      BusinessModel.findById(context.businessId)
        .select('taxRateBps creditLimitEnabled')
        .lean()
        .exec(),
    ),
  ]);

  const taxRateBps = business?.taxRateBps ?? 0;

  return {
    products: products.map((product) => ({
      productId: String(product._id),
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      categoryId: product.categoryId ? String(product.categoryId) : undefined,
      unit: product.unit,
      unitPriceP: product.sellingPriceP,
      taxRateBps: product.taxRateBps ?? taxRateBps,
      stockQuantity: product.stockQuantity,
      trackStock: product.trackStock,
      imageUrl: product.imageUrl,
    })),
    categories: categories.map((category) => ({
      id: String(category._id),
      name: category.name,
    })),
    cashAccounts: accounts.map((account) => ({
      id: String(account._id),
      name: account.name,
      type: account.type,
      provider: account.provider,
      balanceP: account.balanceP,
    })),
    customers: customers.map((customer) => ({
      id: String(customer._id),
      name: customer.name,
      phone: customer.phone,
      balanceP: customer.balanceP,
      creditLimitP: customer.creditLimitP,
    })),
    taxRateBps,
    creditLimitEnabled: business?.creditLimitEnabled ?? false,
  };
}
