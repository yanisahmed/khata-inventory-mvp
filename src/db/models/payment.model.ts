import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface PaymentDoc {
  branchId: Types.ObjectId;
  direction: 'IN' | 'OUT';
  method: 'CASH' | 'BANK' | 'MFS';
  provider?: 'BKASH' | 'NAGAD' | 'ROCKET' | 'OTHER';
  amountP: number;
  cashAccountId: Types.ObjectId;
  entityType: 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE' | 'OTHER';
  entityId?: Types.ObjectId;
  referenceType?: 'SALE' | 'PURCHASE' | 'MANUAL';
  referenceId?: Types.ObjectId;
  /** bKash/Nagad transaction id, cheque number, etc. */
  referenceNo?: string;
  occurredAt: Date;
  note?: string;
  /** Sparse unique â€” protects against a double-submitted payment. */
  idempotencyKey?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const paymentSchema = new Schema<PaymentDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    direction: { type: String, enum: ['IN', 'OUT'], required: true },
    method: { type: String, enum: ['CASH', 'BANK', 'MFS'], required: true },
    provider: {
      type: String,
      enum: ['BKASH', 'NAGAD', 'ROCKET', 'OTHER'],
    },
    amountP: { type: Number, required: true },
    cashAccountId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: 'CashAccount',
    },
    entityType: {
      type: String,
      enum: ['CUSTOMER', 'SUPPLIER', 'EXPENSE', 'OTHER'],
      default: 'OTHER',
    },
    entityId: { type: Schema.Types.ObjectId },
    referenceType: {
      type: String,
      enum: ['SALE', 'PURCHASE', 'MANUAL'],
    },
    referenceId: { type: Schema.Types.ObjectId },
    referenceNo: { type: String, trim: true, maxlength: 64 },
    occurredAt: { type: Date, required: true, default: Date.now },
    note: { type: String, trim: true },
    idempotencyKey: { type: String },
  },
  { timestamps: true, collection: 'payments' },
);

paymentSchema.index({ businessId: 1, branchId: 1, occurredAt: -1 });
paymentSchema.index({
  businessId: 1,
  entityType: 1,
  entityId: 1,
  occurredAt: -1,
});
// A payment may carry an idempotency key, but most do not. A partial index
// keeps the uniqueness guarantee for keyed payments without colliding on
// documents that have no key at all.
paymentSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

export const PaymentModel = models.Payment ?? model('Payment', paymentSchema);
