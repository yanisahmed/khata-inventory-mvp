import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export type CustomerLedgerType =
  | 'OPENING'
  | 'SALE_CREDIT'
  | 'PAYMENT'
  | 'SALE_RETURN'
  | 'ADJUSTMENT'
  | 'CREDIT_NOTE'
  | 'WRITE_OFF';

export interface CustomerLedgerEntryDoc {
  branchId?: Types.ObjectId;
  customerId: Types.ObjectId;
  type: CustomerLedgerType;
  /** DEBIT increases what the customer owes; CREDIT reduces it. */
  direction: 'DEBIT' | 'CREDIT';
  /** Positive magnitude in poisha. */
  amountP: number;
  /** Running balance snapshot after this entry. */
  balanceAfterP: number;
  referenceType?: 'SALE' | 'PAYMENT' | 'RETURN' | 'MANUAL';
  referenceId?: Types.ObjectId;
  dueDate: Date | null;
  note?: string;
  occurredAt: Date;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const customerLedgerEntrySchema = new Schema<CustomerLedgerEntryDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch' },
    customerId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: 'Customer',
    },
    type: {
      type: String,
      enum: [
        'OPENING',
        'SALE_CREDIT',
        'PAYMENT',
        'SALE_RETURN',
        'ADJUSTMENT',
        'CREDIT_NOTE',
        'WRITE_OFF',
      ],
      required: true,
    },
    direction: { type: String, enum: ['DEBIT', 'CREDIT'], required: true },
    amountP: { type: Number, required: true },
    balanceAfterP: { type: Number, required: true },
    referenceType: {
      type: String,
      enum: ['SALE', 'PAYMENT', 'RETURN', 'MANUAL'],
    },
    referenceId: { type: Schema.Types.ObjectId },
    dueDate: { type: Date, default: null },
    note: { type: String, trim: true },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, collection: 'customer_ledger_entries' },
);

// The authoritative customer ledger (plan Â§9.1) â€” queried standalone for
// statements and aging, so it is a separate collection.
customerLedgerEntrySchema.index({
  businessId: 1,
  customerId: 1,
  occurredAt: 1,
});
customerLedgerEntrySchema.index({ businessId: 1, dueDate: 1, amountP: 1 });

export const CustomerLedgerEntryModel =
  models.CustomerLedgerEntry ??
  model('CustomerLedgerEntry', customerLedgerEntrySchema);
