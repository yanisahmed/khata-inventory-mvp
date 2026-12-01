import { Schema, model, models, Types } from 'mongoose';

/**
 * Per-business document counters (plan §14.3).
 *
 * Invoice and purchase-order numbers are allocated by atomically incrementing
 * a counter row inside the sale/purchase transaction, which keeps the
 * sequence gapless and unique.
 */
export interface CounterDoc {
  _id: Types.ObjectId;
  key: string;
  seq: number;
  createdAt: Date;
  updatedAt: Date;
}

const counterSchema = new Schema<CounterDoc>(
  {
    key: { type: String, required: true, unique: true, index: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'counters' },
);

export const CounterModel = models.Counter ?? model('Counter', counterSchema);
