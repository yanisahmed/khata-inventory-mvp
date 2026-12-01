import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface InventoryBalanceDoc {
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  /** On-hand quantity (3 dp). Cached sum of StockMovement deltas. */
  quantity: number;
  /** Reserved quantity â€” reserved workflows land in Phase 2. */
  reservedQuantity: number;
  /** Weighted average cost per unit, in poisha. */
  wacP: number;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const inventoryBalanceSchema = new Schema<InventoryBalanceDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    productId: { type: Schema.Types.ObjectId, required: true, ref: 'Product' },
    quantity: { type: Number, default: 0 },
    reservedQuantity: { type: Number, default: 0 },
    wacP: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'inventory_balances' },
);

// One balance row per product per branch â€” the unique key the conditional
// stock update relies on (plan Â§14.3).
inventoryBalanceSchema.index(
  { businessId: 1, branchId: 1, productId: 1 },
  { unique: true },
);

export const InventoryBalanceModel =
  models.InventoryBalance ??
  model('InventoryBalance', inventoryBalanceSchema);
