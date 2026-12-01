'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  archiveProduct,
  createCategory,
  createProduct,
  createVariant,
  restoreProduct,
  updateProduct,
  type CategoryInput,
  type ProductInput,
} from '@/modules/catalog/service';
import {
  exportProductsCsv,
  importProductsCsv,
  type CsvImportResult,
} from '@/modules/catalog/csv';
import type { ActionResult } from '@/types/domain';

/**
 * Catalog server actions (plan §10.2, M4, M5).
 *
 * The permission is resolved from the session — the client never states who is
 * acting (plan §13).
 */

export async function createProductAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createProduct>>>> {
  try {
    const context = await requireContext('PRODUCT_WRITE');

    const result = await createProduct(context, rawInput);

    revalidatePath('/products');
    revalidatePath('/inventory');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateProductAction(
  productId: string,
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof updateProduct>>>> {
  try {
    const context = await requireContext('PRODUCT_WRITE');

    const result = await updateProduct(context, productId, rawInput);

    revalidatePath('/products');
    revalidatePath('/inventory');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function archiveProductAction(
  productId: string,
): Promise<ActionResult<void>> {
  try {
    const context = await requireContext('PRODUCT_ARCHIVE');

    await archiveProduct(context, productId);

    revalidatePath('/products');
    revalidatePath('/inventory');

    return ok(undefined);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function restoreProductAction(
  productId: string,
): Promise<ActionResult<void>> {
  try {
    const context = await requireContext('PRODUCT_ARCHIVE');

    await restoreProduct(context, productId);

    revalidatePath('/products');
    revalidatePath('/inventory');

    return ok(undefined);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createVariantAction(
  parentProductId: string,
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createVariant>>>> {
  try {
    const context = await requireContext('PRODUCT_WRITE');

    const result = await createVariant(context, parentProductId, rawInput);

    revalidatePath('/products');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createCategoryAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof createCategory>>>> {
  try {
    const context = await requireContext('PRODUCT_WRITE');

    const result = await createCategory(context, rawInput);

    revalidatePath('/products');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function importProductsCsvAction(
  csv: string,
): Promise<ActionResult<CsvImportResult>> {
  try {
    const context = await requireContext('PRODUCT_WRITE');

    const result = await importProductsCsv(context, csv);

    revalidatePath('/products');
    revalidatePath('/inventory');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function exportProductsCsvAction(): Promise<
  ActionResult<{ csv: string }>
> {
  try {
    const context = await requireContext('DATA_EXPORT');

    const csv = await exportProductsCsv(context);

    return ok({ csv });
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { CategoryInput, ProductInput };
