import { Types, type QueryFilter } from 'mongoose';
import { ProductModel, type ProductDoc } from '@/db/models/product.model';
import { CategoryModel, type CategoryDoc } from '@/db/models/category.model';
import { InventoryBalanceModel } from '@/db/models/inventory-balance.model';
import { ScopedRepository, branchFilter, type RepoOptions } from './base.repository';
import type { AppContext } from '@/types/domain';
import type { Unit } from '@/types/domain';

/**
 * Product and category repositories.
 *
 * Prices are stored in poisha (integers) — see the money module.
 */

export interface ProductListFilter {
  search?: string;
  categoryId?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
  branchId?: string;
  lowStockOnly?: boolean;
  /** Include archived and soft-deleted products. */
  includeDeleted?: boolean;
}

export interface ProductWithStock extends ProductDoc {
  stockQuantity: number;
  stockValueP: number;
}

export class ProductRepository extends ScopedRepository<ProductDoc> {
  constructor() {
    super(ProductModel as never);
  }

  async list(
    context: AppContext,
    filter: ProductListFilter = {},
    options: RepoOptions = {},
  ): Promise<ProductDoc[]> {
    const query: QueryFilter<ProductDoc> = {
      ...this.softDeleteFilter(context, options),
    };

    if (filter.status) {
      query.status = filter.status;
    }
    if (filter.categoryId) {
      query.categoryId = new Types.ObjectId(filter.categoryId);
    }
    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      query.$or = [{ name: pattern }, { sku: pattern }, { barcode: pattern }];
    }

    return ProductModel.find(query)
      .session(options.session ?? null)
      .sort({ name: 1 })
      .lean()
      .exec() as unknown as Promise<ProductDoc[]>;
  }

  async findBySku(
    context: AppContext,
    sku: string,
    options: RepoOptions = {},
  ): Promise<ProductDoc | null> {
    return ProductModel.findOne({
      ...this.softDeleteFilter(context, options),
      sku: sku.toUpperCase(),
    })
      .session(options.session ?? null)
      .exec();
  }

  async findByBarcode(
    context: AppContext,
    barcode: string,
    options: RepoOptions = {},
  ): Promise<ProductDoc | null> {
    return ProductModel.findOne({
      ...this.softDeleteFilter(context, options),
      barcode,
    })
      .session(options.session ?? null)
      .exec();
  }

  /**
   * The stock quantity for a product at a branch.
   *
   * Products with no balance row have zero stock.
   */
  async stockAt(
    context: AppContext,
    productId: string,
    branchId: string,
    options: RepoOptions = {},
  ): Promise<number> {
    const balance = await InventoryBalanceModel.findOne({
      businessId: new Types.ObjectId(context.businessId),
      productId: new Types.ObjectId(productId),
      branchId: new Types.ObjectId(branchId),
    })
      .session(options.session ?? null)
      .lean()
      .exec();

    return balance?.quantity ?? 0;
  }

  /** Products with their on-hand quantity for a branch. */
  async listWithStock(
    context: AppContext,
    branchId: string,
    filter: ProductListFilter = {},
    options: RepoOptions = {},
  ): Promise<ProductWithStock[]> {
    const products = await this.list(context, filter, options);

    if (products.length === 0) return [];

    const balances = await InventoryBalanceModel.find({
      businessId: new Types.ObjectId(context.businessId),
      branchId: new Types.ObjectId(branchId),
      productId: { $in: products.map((product) => product._id) },
    })
      .session(options.session ?? null)
      .lean()
      .exec();

    const balanceByProduct = new Map(
      balances.map((balance) => [String(balance.productId), balance]),
    );

    return products.map((product) => {
      const balance = balanceByProduct.get(String(product._id));
      const stockQuantity = balance?.quantity ?? 0;
      return {
        ...product,
        stockQuantity,
        stockValueP: Math.round(stockQuantity * (balance?.wacP ?? 0)),
      };
    });
  }

  /** Products at or below their minimum stock level. */
  async listLowStock(
    context: AppContext,
    branchId: string,
    options: RepoOptions = {},
  ): Promise<ProductWithStock[]> {
    const withStock = await this.listWithStock(
      context,
      branchId,
      { status: 'ACTIVE' },
      options,
    );

    return withStock.filter(
      (product) => product.stockQuantity <= product.minStock,
    );
  }
}

export class CategoryRepository extends ScopedRepository<CategoryDoc> {
  constructor() {
    super(CategoryModel as never);
  }

  async list(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<CategoryDoc[]> {
    return CategoryModel.find(this.softDeleteFilter(context, options))
      .session(options.session ?? null)
      .sort({ name: 1 })
      .lean()
      .exec() as unknown as Promise<CategoryDoc[]>;
  }
}

export interface ProductWriteInput {
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  brand?: string;
  unit: string;
  costPriceP: number;
  sellingPriceP: number;
  mrpPriceP?: number;
  taxRateBps?: number;
  minStock: number;
  trackStock: boolean;
  imageUrl?: string;
  imagePublicId?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  parentProductId?: string | null;
  variantLabel?: string;
}

/** Insert a product. */
export async function insertProduct(
  context: AppContext,
  input: ProductWriteInput,
): Promise<ProductDoc> {
  const [product] = await ProductModel.create([
    {
      name: input.name,
      sku: input.sku,
      barcode: input.barcode,
      categoryId: input.categoryId
        ? new Types.ObjectId(input.categoryId)
        : undefined,
      brand: input.brand,
      unit: input.unit,
      costPriceP: input.costPriceP,
      sellingPriceP: input.sellingPriceP,
      mrpPriceP: input.mrpPriceP,
      taxRateBps: input.taxRateBps,
      minStock: input.minStock,
      trackStock: input.trackStock,
      imageUrl: input.imageUrl,
      imagePublicId: input.imagePublicId,
      status: input.status,
      parentProductId: input.parentProductId
        ? new Types.ObjectId(input.parentProductId)
        : null,
      variantLabel: input.variantLabel,
      businessId: new Types.ObjectId(context.businessId),
      createdBy: new Types.ObjectId(context.userId),
      deletedAt: null,
    },
  ]);

  return product;
}

/** Update the mutable fields of a product. */
export async function updateProductFields(
  context: AppContext,
  productId: string,
  update: Record<string, unknown>,
): Promise<void> {
  await ProductModel.updateOne(
    {
      _id: new Types.ObjectId(productId),
      businessId: new Types.ObjectId(context.businessId),
    },
    { $set: update },
  );
}

/** Insert a category. */
export async function insertCategory(
  context: AppContext,
  input: { name: string; parentId?: string },
): Promise<CategoryDoc> {
  const [category] = await CategoryModel.create([
    {
      name: input.name,
      parentId: input.parentId ? new Types.ObjectId(input.parentId) : null,
      businessId: new Types.ObjectId(context.businessId),
      createdBy: new Types.ObjectId(context.userId),
      deletedAt: null,
    },
  ]);

  return category;
}

export const productRepository = new ProductRepository();
export const categoryRepository = new CategoryRepository();

/**
 * Re-exported document types so that domain modules can describe catalog
 * documents without importing a Mongoose model path directly — the ESLint
 * boundary rule keeps models behind the repository layer.
 */
export type { ProductDoc } from '@/db/models/product.model';
export type { CategoryDoc } from '@/db/models/category.model';

export type { Unit };
export { branchFilter };
