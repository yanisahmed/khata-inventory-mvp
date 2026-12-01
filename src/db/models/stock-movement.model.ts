import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export type StockMovementReason =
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

export interface StockMovementDoc {
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  type: StockMovementReason;
  /** Signed quantity change. */
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  /** Cost applied by this movement, in poisha per unit. */
  unitCostP: number;
  referenceType?: 'SALE' | 'PURCHASE' | 'ADJUSTMENT' | 'OPENING' | 'RETURN';
  referenceId?: Types.ObjectId;
  reason?: string;
  note?: string;
  performedBy: Types.ObjectId;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const stockMovementSchema = new Schema<StockMovementDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    productId: { type: Schema.Types.ObjectId, required: true, ref: 'Product' },
    type: {
      type: String,
      enum: [
        'OPENING',
        'PURCHASE_IN',
        'PURCHASE_RETURN',
        'SALE_OUT',
        'SALE_RETURN',
        'ADJUSTMENT_DAMAGED',
        'ADJUSTMENT_EXPIRED',
        'ADJUSTMENT_LOST',
        'ADJUSTMENT_CORRECTION',
        'TRANSFER_IN',
        'TRANSFER_OUT',
        'VOID_REVERSAL',
      ],
      required: true,
    },
    quantityDelta: { type: Number, required: true },
    quantityBefore: { type: Number, required: true },
    quantityAfter: { type: Number, required: true },
    unitCostP: { type: Number, default: 0 },
    referenceType: {
      type: String,
      enum: ['SALE', 'PURCHASE', 'ADJUSTMENT', 'OPENING', 'RETURN'],
    },
    referenceId: { type: Schema.Types.ObjectId },
    reason: { type: String, trim: true },
    note: { type: String, trim: true },
    performedBy: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
  },
  { timestamps: true, collection: 'stock_movements' },
);

// The append-only stock ledger (plan Â§11.7). Rows are never updated or deleted.
stockMovementSchema.index({ businessId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, branchId: 1, createdAt: -1 });
stockMovementSchema.index({ businessId: 1, referenceType: 1, referenceId: 1 });

export const StockMovementModel =
  models.StockMovement ?? model('StockMovement', stockMovementSchema);
