import { z } from 'zod';
import { Types } from 'mongoose';
import { connectToDatabase } from '@/db/client';
import {
  categoryRepository,
  insertCategory,
  insertProduct,
  productRepository,
  updateProductFields,
} from '@/db/repositories/product.repository';
import { AppError } from '@/modules/common/errors';
import { takaToPoisha } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { AppContext } from '@/types/domain';

/**
 * Catalog service (plan §10.2, M4, M5).
 *
 * Product CRUD, stock-bearing variants and CSV import/export.
 *
 * The catalog module never touches a Mongoose model directly — the product
 * and category repositories own the queries, which is where business scoping
 * is enforced (plan §12).
 */

export const ProductInput = z.object({
  name: z.string().trim().min(1).max(200),
  sku: z.string().trim().max(64).optional(),
  barcode: z.string().trim().max(64).optional(),
  categoryId: z.string().min(1).optional(),
  brand: z.string().trim().max(80).optional(),
  unit: z
    .enum(['PCS', 'KG', 'G', 'L', 'ML', 'BOX', 'PACK', 'DOZEN', 'METER'])
    .default('PCS'),
  /** Cost price in taka — converted to poisha here. */
  costPrice: z.number().min(0).max(90_000_000),
  /** Selling price in taka. */
  sellingPrice: z.number().min(0).max(90_000_000),
  mrpPrice: z.number().min(0).max(90_000_000).optional(),
  taxRateBps: z.number().int().min(0).max(10_000).optional(),
  minStock: z.number().min(0).max(1_000_000).default(0),
  trackStock: z.boolean().default(true),
  imageUrl: z.string().url().max(500).optional(),
  imagePublicId: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

export type ProductInput = z.infer<typeof ProductInput>;

export const CategoryInput = z.object({
  name: z.string().trim().min(1).max(120),
  parentId: z.string().min(1).optional(),
});

export type CategoryInput = z.infer<typeof CategoryInput>;

export interface ProductDto {
  id: string;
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
  status: 'ACTIVE' | 'ARCHIVED';
  parentProductId?: string | null;
  variantLabel?: string;
}

/** Create a product. */
export async function createProduct(
  context: AppContext,
  rawInput: unknown,
): Promise<ProductDto> {
  await connectToDatabase();

  const parsed = ProductInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The product details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  if (input.sku) {
    const existing = await productRepository.findBySku(context, input.sku);
    if (existing) {
      throw AppError.conflict('A product with this SKU already exists.');
    }
  }

  if (input.barcode) {
    const existing = await productRepository.findByBarcode(
      context,
      input.barcode,
    );
    if (existing) {
      throw AppError.conflict('A product with this barcode already exists.');
    }
  }

  const product = await insertProduct(context, {
    name: input.name,
    sku: input.sku?.toUpperCase(),
    barcode: input.barcode,
    categoryId: input.categoryId,
    brand: input.brand,
    unit: input.unit,
    costPriceP: takaToPoisha(input.costPrice),
    sellingPriceP: takaToPoisha(input.sellingPrice),
    mrpPriceP: input.mrpPrice === undefined ? undefined : takaToPoisha(input.mrpPrice),
    taxRateBps: input.taxRateBps,
    minStock: normalizeQuantity(input.minStock),
    trackStock: input.trackStock,
    imageUrl: input.imageUrl,
    imagePublicId: input.imagePublicId,
    status: input.status,
  });

  return toProductDto(product);
}

/** Update a product. */
export async function updateProduct(
  context: AppContext,
  productId: string,
  rawInput: unknown,
): Promise<ProductDto> {
  await connectToDatabase();

  const parsed = ProductInput.partial().safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The product details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const existing = await productRepository.findById(context, productId);
  if (!existing) {
    throw AppError.notFound('Product not found.');
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name;
  if (input.sku !== undefined) update.sku = input.sku.toUpperCase();
  if (input.barcode !== undefined) update.barcode = input.barcode;
  if (input.categoryId !== undefined) {
    update.categoryId = input.categoryId
      ? new Types.ObjectId(input.categoryId)
      : null;
  }
  if (input.brand !== undefined) update.brand = input.brand;
  if (input.unit !== undefined) update.unit = input.unit;
  if (input.costPrice !== undefined) {
    update.costPriceP = takaToPoisha(input.costPrice);
  }
  if (input.sellingPrice !== undefined) {
    update.sellingPriceP = takaToPoisha(input.sellingPrice);
  }
  if (input.mrpPrice !== undefined) {
    update.mrpPriceP = takaToPoisha(input.mrpPrice);
  }
  if (input.taxRateBps !== undefined) update.taxRateBps = input.taxRateBps;
  if (input.minStock !== undefined) {
    update.minStock = normalizeQuantity(input.minStock);
  }
  if (input.trackStock !== undefined) update.trackStock = input.trackStock;
  if (input.imageUrl !== undefined) update.imageUrl = input.imageUrl;
  if (input.imagePublicId !== undefined) {
    update.imagePublicId = input.imagePublicId;
  }
  if (input.status !== undefined) update.status = input.status;

  await updateProductFields(context, productId, update);

  const updated = await productRepository.findById(context, productId);
  if (!updated) {
    throw AppError.notFound('Product not found.');
  }

  return toProductDto(updated);
}

/**
 * Archive a product.
 *
 * The product is soft-deleted rather than removed — it may be referenced by
 * stock movements, sales and purchase history (plan §14.5).
 */
export async function archiveProduct(
  context: AppContext,
  productId: string,
): Promise<void> {
  await connectToDatabase();

  const existing = await productRepository.findById(context, productId);
  if (!existing) {
    throw AppError.notFound('Product not found.');
  }

  await updateProductFields(context, productId, {
    status: 'ARCHIVED',
    deletedAt: new Date(),
  });
}

/** Restore an archived product. */
export async function restoreProduct(
  context: AppContext,
  productId: string,
): Promise<void> {
  await connectToDatabase();

  await updateProductFields(context, productId, {
    status: 'ACTIVE',
    deletedAt: null,
  });
}

/**
 * Create a stock-bearing variant.
 *
 * Each variant is its own `Product` with a `parentProductId` — the stock
 * math stays per-SKU (plan U4).
 */
export async function createVariant(
  context: AppContext,
  parentProductId: string,
  rawInput: unknown,
): Promise<ProductDto> {
  await connectToDatabase();

  const parent = await productRepository.findById(context, parentProductId);
  if (!parent) {
    throw AppError.notFound('Parent product not found.');
  }

  const parsed = ProductInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The variant details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const variant = await insertProduct(context, {
    name: input.name,
    sku: input.sku?.toUpperCase(),
    barcode: input.barcode,
    categoryId: parent.categoryId ? String(parent.categoryId) : undefined,
    brand: input.brand ?? parent.brand,
    unit: input.unit ?? parent.unit,
    costPriceP: takaToPoisha(input.costPrice),
    sellingPriceP: takaToPoisha(input.sellingPrice),
    mrpPriceP: input.mrpPrice === undefined ? undefined : takaToPoisha(input.mrpPrice),
    taxRateBps: input.taxRateBps,
    minStock: normalizeQuantity(input.minStock),
    trackStock: input.trackStock,
    imageUrl: input.imageUrl ?? parent.imageUrl,
    status: input.status,
    parentProductId,
    variantLabel: input.name,
  });

  return toProductDto(variant);
}

/** Create a category. */
export async function createCategory(
  context: AppContext,
  rawInput: unknown,
): Promise<{ id: string; name: string }> {
  await connectToDatabase();

  const parsed = CategoryInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The category details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const existing = (await categoryRepository.list(context)).find(
    (category) => category.name === input.name,
  );

  if (existing) {
    throw AppError.conflict('A category with this name already exists.');
  }

  const category = await insertCategory(context, {
    name: input.name,
    parentId: input.parentId,
  });

  return { id: String(category._id), name: category.name };
}

/** Shape a product document for the API. */
function toProductDto(product: {
  _id: unknown;
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: unknown;
  brand?: string;
  unit: string;
  costPriceP: number;
  sellingPriceP: number;
  mrpPriceP?: number;
  taxRateBps?: number;
  minStock: number;
  trackStock: boolean;
  imageUrl?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  parentProductId?: unknown;
  variantLabel?: string;
}): ProductDto {
  return {
    id: String(product._id),
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    categoryId: product.categoryId ? String(product.categoryId) : undefined,
    brand: product.brand,
    unit: product.unit,
    costPriceP: product.costPriceP,
    sellingPriceP: product.sellingPriceP,
    mrpPriceP: product.mrpPriceP,
    taxRateBps: product.taxRateBps,
    minStock: product.minStock,
    trackStock: product.trackStock,
    imageUrl: product.imageUrl,
    status: product.status,
    parentProductId: product.parentProductId
      ? String(product.parentProductId)
      : null,
    variantLabel: product.variantLabel,
  };
}
