import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import { applyStockChange, getBalance } from '@/modules/inventory/ledger';
import { listMovements } from '@/db/repositories/inventory.repository';
import { productRepository } from '@/db/repositories/product.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { AppContext, StockMovementReason } from '@/types/domain';

/**
 * Stock adjustments and opening stock (plan §8.8, US-07, M6, M7).
 *
 * A quantity NEVER changes without a StockMovement. A negative adjustment
 * requires a reason and a note — there is no way to silently reduce stock —
 * and every adjustment writes an audit entry.
 */

export const AdjustmentReason = z.enum([
  'DAMAGED',
  'EXPIRED',
  'LOST',
  'CORRECTION',
  'RETURN_TO_SUPPLIER',
]);

export type AdjustmentReason = z.infer<typeof AdjustmentReason>;

export const AdjustStockInput = z
  .object({
    branchId: z.string().min(1),
    productId: z.string().min(1),
    /** Signed quantity change — negative reduces the stock. */
    quantityDelta: z.number().refine((value) => value !== 0, {
      message: 'The adjustment must change the quantity.',
    }),
    /** The unit cost applied to the movement. */
    unitCostP: z.number().int().min(0).default(0),
    reason: AdjustmentReason,
    note: z.string().trim().max(500),
  })
  .superRefine((value, ctx) => {
    // A reason and a note are mandatory for a negative adjustment (US-07).
    if (value.quantityDelta < 0 && value.note.trim().length < 3) {
      ctx.addIssue({
        code: 'custom',
        path: ['note'],
        message: 'A note is required when reducing the stock.',
      });
    }
  });

export type AdjustStockInput = z.infer<typeof AdjustStockInput>;

export const OpeningStockInput = z.object({
  branchId: z.string().min(1),
  entries: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive().max(1_000_000),
        unitCostP: z.number().int().min(0).default(0),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(500),
});

export type OpeningStockInput = z.infer<typeof OpeningStockInput>;

export interface AdjustmentResult {
  productId: string;
  quantityBefore: number;
  quantityAfter: number;
  wacP: number;
}

export interface LowStockItem {
  productId: string;
  name: string;
  sku?: string;
  unit: string;
  quantity: number;
  minStock: number;
  branchId: string;
}

/**
 * Apply a stock adjustment.
 *
 * The adjustment always produces a StockMovement and an audit entry — the
 * inventory value changes as a consequence, never directly.
 */
export async function adjustStock(
  context: AppContext,
  rawInput: unknown,
): Promise<AdjustmentResult> {
  await connectToDatabase();

  const parsed = AdjustStockInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The adjustment details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const product = await productRepository.findById(context, input.productId);
  if (!product) {
    throw AppError.notFound('Product not found.');
  }

  const quantityDelta = normalizeQuantity(input.quantityDelta);

  return withTx(async (session) => {
    const result = await applyStockChange(
      context,
      {
        branchId: input.branchId,
        productId: input.productId,
        quantityDelta,
        unitCostP: input.unitCostP,
        type: movementTypeFor(input.reason),
        referenceType: 'ADJUSTMENT',
        reason: input.reason,
        note: input.note,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'ADJUSTMENT',
        entityType: 'Product',
        entityId: input.productId,
        summary: `Adjusted ${product.name} by ${quantityDelta} — ${input.reason}`,
        before: { quantity: result.quantityBefore },
        after: { quantity: result.quantityAfter, reason: input.reason },
        branchId: input.branchId,
      },
      session,
    );

    return {
      productId: input.productId,
      quantityBefore: result.quantityBefore,
      quantityAfter: result.quantityAfter,
      wacP: result.wacP,
    };
  });
}

/**
 * Set the opening stock for a branch.
 *
 * The entries are applied as `OPENING` movements, so the ledger tells the
 * same story as the balance.
 */
export async function setOpeningStock(
  context: AppContext,
  rawInput: unknown,
): Promise<AdjustmentResult[]> {
  await connectToDatabase();

  const parsed = OpeningStockInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The opening stock details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const results: AdjustmentResult[] = [];

    for (const entry of input.entries) {
      const product = await productRepository.findById(
        context,
        entry.productId,
        { session },
      );

      if (!product) {
        throw AppError.notFound('Product not found.');
      }

      const result = await applyStockChange(
        context,
        {
          branchId: input.branchId,
          productId: entry.productId,
          quantityDelta: entry.quantity,
          unitCostP: entry.unitCostP,
          type: 'OPENING',
          referenceType: 'OPENING',
          note: entry.note ?? 'Opening stock',
        },
        session,
      );

      await recordAudit(
        context,
        {
          action: 'ADJUSTMENT',
          entityType: 'Product',
          entityId: entry.productId,
          summary: `Opening stock for ${product.name}: ${entry.quantity}`,
          after: { quantity: result.quantityAfter },
          branchId: input.branchId,
        },
        session,
      );

      results.push({
        productId: entry.productId,
        quantityBefore: result.quantityBefore,
        quantityAfter: result.quantityAfter,
        wacP: result.wacP,
      });
    }

    return results;
  });
}

/**
 * The products at or below their minimum stock at a branch.
 *
 * The quantity shown is the on-hand quantity — reservations are Phase 2
 * (US-13).
 */
export async function listLowStock(
  context: AppContext,
  branchId: string,
): Promise<LowStockItem[]> {
  await connectToDatabase();

  const products = await productRepository.list(context, { status: 'ACTIVE' });
  const items: LowStockItem[] = [];

  for (const product of products) {
    const balance = await getBalance(context, branchId, String(product._id));

    const quantity = balance?.quantity ?? 0;

    if (quantity <= product.minStock) {
      items.push({
        productId: String(product._id),
        name: product.name,
        sku: product.sku,
        unit: product.unit,
        quantity,
        minStock: product.minStock,
        branchId,
      });
    }
  }

  return items.sort((a, b) => a.quantity - b.quantity);
}

/** The stock movement history. */
export async function getMovementHistory(
  context: AppContext,
  filter: {
    branchId?: string;
    productId?: string;
    type?: StockMovementReason;
    from?: Date;
    to?: Date;
  } = {},
): ReturnType<typeof listMovements> {
  await connectToDatabase();
  return listMovements(context, filter);
}

/** The movement type for an adjustment reason. */
function movementTypeFor(
  reason: AdjustmentReason,
): 'ADJUSTMENT_DAMAGED' | 'ADJUSTMENT_EXPIRED' | 'ADJUSTMENT_LOST' | 'ADJUSTMENT_CORRECTION' {
  switch (reason) {
    case 'DAMAGED':
      return 'ADJUSTMENT_DAMAGED';
    case 'EXPIRED':
      return 'ADJUSTMENT_EXPIRED';
    case 'LOST':
      return 'ADJUSTMENT_LOST';
    default:
      return 'ADJUSTMENT_CORRECTION';
  }
}
