import { Types, type ClientSession } from 'mongoose';
import { InventoryBalanceModel, type InventoryBalanceDoc } from '../models/inventory-balance.model';
import { StockMovementModel, type StockMovementDoc } from '../models/stock-movement.model';
import { AppError } from '@/modules/common/errors';
import { normalizeQuantity } from '@/modules/common/quantity';
import { recalculateWac } from '@/modules/inventory/costing';
import type { AppContext } from '@/types/domain';

/**
 * Inventory balance and stock-movement repository (plan §12).
 *
 * The repository owns the atomic stock primitives. `modules/inventory` calls
 * these functions rather than touching the models, so the business scoping
 * and the "quantity only changes through a movement" invariant are enforced
 * in one place.
 */

export interface BalanceSnapshot {
  quantity: number;
  wacP: number;
}

export interface StockDeltaInput {
  branchId: string;
  productId: string;
  /** Signed quantity change. */
  quantityDelta: number;
  unitCostP: number;
  type:
    | 'OPENING'
    | 'PURCHASE_IN'
    | 'PURCHASE_RETURN'
    | 'SALE_OUT'
    | 'SALE_RETURN'
    | 'ADJUSTMENT_DAMAGED'
    | 'ADJUSTMENT_EXPIRED'
    | 'ADJUSTMENT_LOST'
    | 'ADJUSTMENT_CORRECTION'
    | 'TRANSFER_IN'
    | 'TRANSFER_OUT'
    | 'VOID_REVERSAL';
  referenceType?: 'SALE' | 'PURCHASE' | 'ADJUSTMENT' | 'OPENING' | 'RETURN';
  referenceId?: string;
  reason?: string;
  note?: string;
}

export interface StockDeltaResult {
  quantityBefore: number;
  quantityAfter: number;
  wacP: number;
}

/** The balance row for a product at a branch, or null when there is none. */
export async function findBalance(
  context: AppContext,
  branchId: string,
  productId: string,
  session?: ClientSession,
): Promise<InventoryBalanceDoc | null> {
  return InventoryBalanceModel.findOne({
    businessId: new Types.ObjectId(context.businessId),
    branchId: new Types.ObjectId(branchId),
    productId: new Types.ObjectId(productId),
  })
    .session(session ?? null)
    .exec();
}

/** Read the on-hand quantity and weighted average cost for a product. */
export async function readBalance(
  context: AppContext,
  branchId: string,
  productId: string,
  session?: ClientSession,
): Promise<BalanceSnapshot | null> {
  const balance = await findBalance(context, branchId, productId, session);
  if (!balance) return null;
  return { quantity: balance.quantity, wacP: balance.wacP };
}

/**
 * Apply a stock change and record the matching movement.
 *
 * A negative delta uses a conditional update (`quantity >= required`), so two
 * concurrent sales can never oversell the same SKU (plan §14.3, US-15). The
 * post-update values come from the update's own return value: inside a
 * transaction a re-read would still see the transaction's snapshot, not the
 * value this write produced.
 */
export async function applyStockDelta(
  context: AppContext,
  input: StockDeltaInput,
  session: ClientSession,
): Promise<StockDeltaResult> {
  const branchId = new Types.ObjectId(input.branchId);
  const productId = new Types.ObjectId(input.productId);
  const delta = normalizeQuantity(input.quantityDelta);

  if (delta === 0) {
    throw AppError.validation('The stock change must not be zero.');
  }

  const businessId = new Types.ObjectId(context.businessId);

  const existingBalance = await findBalance(
    context,
    input.branchId,
    input.productId,
    session,
  );

  let balance: InventoryBalanceDoc;

  if (!existingBalance) {
    if (delta < 0) {
      throw AppError.insufficientStock(
        'There is no stock on hand for this product at this branch.',
      );
    }

    const [created] = await InventoryBalanceModel.create(
      [
        {
          branchId,
          productId,
          quantity: 0,
          reservedQuantity: 0,
          wacP: 0,
          businessId,
          createdBy: new Types.ObjectId(context.userId),
          deletedAt: null,
        },
      ],
      { session },
    );

    balance = created;
  } else {
    balance = existingBalance;
  }

  const quantityBefore = normalizeQuantity(balance.quantity);

  if (delta < 0) {
    const required = Math.abs(delta);

    const updated = await InventoryBalanceModel.findOneAndUpdate(
      {
        _id: balance._id,
        quantity: { $gte: required },
      },
      { $inc: { quantity: -required } },
      { session, returnDocument: 'after' },
    );

    if (!updated) {
      throw AppError.insufficientStock(
        `Only ${quantityBefore} available — ${required} required.`,
      );
    }

    const quantityAfter = normalizeQuantity(updated.quantity);

    await appendMovement(
      context,
      {
        branchId,
        productId,
        delta,
        quantityBefore,
        quantityAfter,
        unitCostP: input.unitCostP,
        type: input.type,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        reason: input.reason,
        note: input.note,
        businessId,
      },
      session,
    );

    return {
      quantityBefore,
      quantityAfter,
      wacP: updated.wacP,
    };
  }

  // Stock IN — recompute the weighted average cost.
  const newWacP = recalculateWac(
    { quantity: quantityBefore, wacP: balance.wacP },
    delta,
    input.unitCostP,
  );

  const updated = await InventoryBalanceModel.findOneAndUpdate(
    { _id: balance._id },
    { $inc: { quantity: delta }, $set: { wacP: newWacP } },
    { session, returnDocument: 'after' },
  );

  if (!updated) {
    throw AppError.conflict('The stock balance could not be updated.');
  }

  const quantityAfter = normalizeQuantity(updated.quantity);

  await appendMovement(
    context,
    {
      branchId,
      productId,
      delta,
      quantityBefore,
      quantityAfter,
      unitCostP: input.unitCostP,
      type: input.type,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      reason: input.reason,
      note: input.note,
      businessId,
    },
    session,
  );

  return {
    quantityBefore,
    quantityAfter,
    wacP: updated.wacP,
  };
}

/** Append a stock movement. Movements are never updated or deleted. */
async function appendMovement(
  context: AppContext,
  data: {
    branchId: Types.ObjectId;
    productId: Types.ObjectId;
    delta: number;
    quantityBefore: number;
    quantityAfter: number;
    unitCostP: number;
    type: StockDeltaInput['type'];
    referenceType?: StockDeltaInput['referenceType'];
    referenceId?: string;
    reason?: string;
    note?: string;
    businessId: Types.ObjectId;
  },
  session: ClientSession,
): Promise<void> {
  await StockMovementModel.create(
    [
      {
        branchId: data.branchId,
        productId: data.productId,
        type: data.type,
        quantityDelta: data.delta,
        quantityBefore: data.quantityBefore,
        quantityAfter: data.quantityAfter,
        unitCostP: Math.round(data.unitCostP),
        referenceType: data.referenceType,
        referenceId: data.referenceId
          ? new Types.ObjectId(data.referenceId)
          : undefined,
        reason: data.reason,
        note: data.note,
        performedBy: new Types.ObjectId(context.userId),
        businessId: data.businessId,
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );
}

export interface MovementListFilter {
  branchId?: string;
  productId?: string;
  type?: StockMovementDoc['type'];
  from?: Date;
  to?: Date;
  referenceType?: string;
  referenceId?: string;
}

/** The append-only movement history for a business. */
export async function listMovements(
  context: AppContext,
  filter: MovementListFilter = {},
  limit = 200,
): Promise<StockMovementDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.branchId) {
    query.branchId = new Types.ObjectId(filter.branchId);
  }
  if (filter.productId) {
    query.productId = new Types.ObjectId(filter.productId);
  }
  if (filter.type) {
    query.type = filter.type;
  }
  if (filter.referenceType) {
    query.referenceType = filter.referenceType;
  }
  if (filter.referenceId) {
    query.referenceId = new Types.ObjectId(filter.referenceId);
  }
  if (filter.from || filter.to) {
    query.createdAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }

  return StockMovementModel.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<StockMovementDoc[]>;
}

/**
 * The sum of the movement deltas for a product at a branch.
 *
 * This is the authoritative quantity (plan §11.7); the cached balance is
 * reconciled against it.
 */
export async function sumMovementQuantity(
  context: AppContext,
  branchId: string,
  productId: string,
  session?: ClientSession,
): Promise<number> {
  const [result] = await StockMovementModel.aggregate<{ total: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(context.businessId),
        branchId: new Types.ObjectId(branchId),
        productId: new Types.ObjectId(productId),
        deletedAt: null,
      },
    },
    { $group: { _id: null, total: { $sum: '$quantityDelta' } } },
  ]).session(session ?? null).exec();

  return normalizeQuantity(result?.total ?? 0);
}
