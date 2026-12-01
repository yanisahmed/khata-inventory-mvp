import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { productRepository, categoryRepository } from '@/db/repositories/product.repository';
import { AppError } from '@/modules/common/errors';
import { takaToPoisha } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';
import { insertProduct, updateProductFields } from '@/db/repositories/product.repository';
import type { AppContext } from '@/types/domain';
import type { ProductDoc } from '@/db/repositories/product.repository';

/**
 * Product CSV import and export (plan §10.2, M4, §14.4).
 *
 * Each row is parsed on its own: a row that fails validation is reported and
 * skipped, and the rest of the file still imports. The report names the row
 * number and the field that failed, so the shop owner can fix the CSV and
 * re-import just the broken rows.
 */

/** The CSV column order used for both import and export. */
export const PRODUCT_CSV_COLUMNS = [
  'name',
  'sku',
  'barcode',
  'category',
  'brand',
  'unit',
  'costPrice',
  'sellingPrice',
  'minStock',
  'trackStock',
] as const;

const ProductCsvRow = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  sku: z.string().trim().optional(),
  barcode: z.string().trim().optional(),
  category: z.string().trim().optional(),
  brand: z.string().trim().optional(),
  unit: z
    .enum(['PCS', 'KG', 'G', 'L', 'ML', 'BOX', 'PACK', 'DOZEN', 'METER'])
    .default('PCS'),
  costPrice: z.coerce
    .number({ error: 'Cost price must be a number' })
    .min(0, 'Cost price must be zero or more'),
  sellingPrice: z.coerce
    .number({ error: 'Selling price must be a number' })
    .min(0, 'Selling price must be zero or more'),
  minStock: z.coerce
    .number({ error: 'Min stock must be a number' })
    .min(0)
    .default(0),
  trackStock: z
    .union([z.boolean(), z.string()])
    .transform((value) =>
      typeof value === 'boolean'
        ? value
        : ['true', '1', 'yes', 'y'].includes(value.trim().toLowerCase()),
    )
    .default(true),
});

export interface CsvRowError {
  /** The 1-based row number in the source file. */
  row: number;
  field: string;
  message: string;
}

export interface CsvImportResult {
  imported: number;
  updated: number;
  failed: number;
  errors: CsvRowError[];
}

/**
 * CSV headers are matched case-insensitively and normalised to the canonical
 * schema keys, so `Cost Price`, `costprice` and `costPrice` all resolve to
 * `costPrice`. Without this the coerced numeric columns receive an empty
 * string and fail validation with `NaN`.
 */
const CSV_COLUMN_KEYS: Record<string, string> = {
  costprice: 'costPrice',
  sellingprice: 'sellingPrice',
  minstock: 'minStock',
  parentproductid: 'parentProductId',
};

/**
 * Parse a CSV string into rows.
 *
 * Handles quoted fields and embedded commas — a product name like
 * `Rice, 5kg` must not split into two columns.
 */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];

    if (inQuotes) {
      if (char === '"') {
        if (csv[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter(
    (entry) => entry.some((cell) => cell.trim() !== ''),
  );
}

/**
 * Import products from a CSV file.
 *
 * A row whose SKU or barcode matches an existing product updates that
 * product; every other row creates a new one.
 */
export async function importProductsCsv(
  context: AppContext,
  csv: string,
): Promise<CsvImportResult> {
  await connectToDatabase();

  const rows = parseCsv(csv);
  const result: CsvImportResult = {
    imported: 0,
    updated: 0,
    failed: 0,
    errors: [],
  };

  if (rows.length === 0) {
    return result;
  }

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const columnIndex = new Map(
    header.map((name, index) => [CSV_COLUMN_KEYS[name] ?? name, index]),
  );

  if (!columnIndex.has('name') || !columnIndex.has('sellingPrice')) {
    throw AppError.validation(
      `The CSV must have "name" and "sellingPrice" columns. Found: ${rows[0].join(', ')}`,
    );
  }

  const categories = await categoryRepository.list(context);
  const categoryByName = new Map(
    categories.map((category) => [category.name.toLowerCase(), category]),
  );

  const existingProducts = await productRepository.list(context, {
    includeDeleted: true,
  });
  const existingBySku = new Map(
    existingProducts
      .filter((product) => product.sku)
      .map((product) => [product.sku!.toUpperCase(), product]),
  );
  const existingByBarcode = new Map(
    existingProducts
      .filter((product) => product.barcode)
      .map((product) => [product.barcode!, product]),
  );

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const cells = rows[rowIndex];
    const raw: Record<string, string> = {};

    for (const [name, index] of columnIndex) {
      raw[name] = (cells[index] ?? '').trim();
    }

    const parsed = ProductCsvRow.safeParse(raw);

    if (!parsed.success) {
      result.failed += 1;
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<
        string,
        string[] | undefined
      >;
      const firstField = Object.keys(fieldErrors)[0] ?? 'row';
      result.errors.push({
        row: rowIndex + 1,
        field: firstField,
        message: fieldErrors[firstField]?.[0] ?? 'Invalid row',
      });
      continue;
    }

    const input = parsed.data;

    try {
      const existing =
        (input.sku ? existingBySku.get(input.sku.toUpperCase()) : undefined) ??
        (input.barcode ? existingByBarcode.get(input.barcode) : undefined);

      const category = input.category
        ? categoryByName.get(input.category.toLowerCase())
        : undefined;

      if (existing) {
        await updateProductFields(context, String(existing._id), {
          name: input.name,
          sku: input.sku?.toUpperCase(),
          barcode: input.barcode,
          categoryId: category ? category._id : existing.categoryId,
          brand: input.brand,
          unit: input.unit,
          costPriceP: takaToPoisha(input.costPrice),
          sellingPriceP: takaToPoisha(input.sellingPrice),
          minStock: normalizeQuantity(input.minStock),
          trackStock: input.trackStock,
        });
        result.updated += 1;
      } else {
        const product = await insertProduct(context, {
          name: input.name,
          sku: input.sku?.toUpperCase(),
          barcode: input.barcode,
          categoryId: category ? String(category._id) : undefined,
          brand: input.brand,
          unit: input.unit,
          costPriceP: takaToPoisha(input.costPrice),
          sellingPriceP: takaToPoisha(input.sellingPrice),
          minStock: normalizeQuantity(input.minStock),
          trackStock: input.trackStock,
          status: 'ACTIVE',
        });

        if (product.sku) {
          existingBySku.set(product.sku.toUpperCase(), product);
        }
        if (product.barcode) {
          existingByBarcode.set(product.barcode, product);
        }

        result.imported += 1;
      }
    } catch (error) {
      result.failed += 1;
      result.errors.push({
        row: rowIndex + 1,
        field: 'row',
        message:
          error instanceof Error ? error.message : 'The row could not be saved.',
      });
    }
  }

  return result;
}

/** Escape a CSV cell. */
function escapeCsv(value: string | number | boolean | undefined): string {
  if (value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Export the products as a CSV string. */
export async function exportProductsCsv(
  context: AppContext,
): Promise<string> {
  await connectToDatabase();

  const products = await productRepository.list(context, {
    includeDeleted: true,
  });

  const categories = await categoryRepository.list(context);
  const categoryNameById = new Map(
    categories.map((category) => [String(category._id), category.name]),
  );

  const lines = [PRODUCT_CSV_COLUMNS.join(',')];

  for (const product of products) {
    lines.push(
      [
        escapeCsv(product.name),
        escapeCsv(product.sku),
        escapeCsv(product.barcode),
        escapeCsv(
          product.categoryId
            ? categoryNameById.get(String(product.categoryId))
            : undefined,
        ),
        escapeCsv(product.brand),
        escapeCsv(product.unit),
        escapeCsv(product.costPriceP / 100),
        escapeCsv(product.sellingPriceP / 100),
        escapeCsv(product.minStock),
        escapeCsv(product.trackStock),
      ].join(','),
    );
  }

  return lines.join('\n');
}

export type { ProductDoc };
