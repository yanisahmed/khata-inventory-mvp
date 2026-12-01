import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export type SupplierLedgerType =
  | 'OPENING'
  | 'PURCHASE_CREDIT'
  | 'PURCHASE_PAYMENT'
  | 'PURCHASE_RETURN'
  | 'ADJUSTMENT';

export interface SupplierLedgerEntryDoc {
  branchId?: Types.ObjectId;
  supplierId: Types.ObjectId;
  type: SupplierLedgerType;
  /** CREDIT increases what the business owes; DEBIT reduces it. */
  direction: 'DEBIT' | 'CREDIT';
  amountP: number;
  balanceAfterP: number;
  referenceType?: 'PURCHASE' | 'PAYMENT' | 'RETURN' | 'MANUAL';
  referenceId?: Types.ObjectId;
  note?: string;
  occurredAt: Date;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const supplierLedgerEntrySchema = new Schema<SupplierLedgerEntryDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch' },
    supplierId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: 'Supplier',
    },
    type: {
      type: String,
      enum: [
        'OPENING',
        'PURCHASE_CREDIT',
        'PURCHASE_PAYMENT',
        'PURCHASE_RETURN',
        'ADJUSTMENT',
      ],
      required: true,
    },
    direction: { type: String, enum: ['DEBIT', 'CREDIT'], required: true },
    amountP: { type: Number, required: true },
    balanceAfterP: { type: Number, required: true },
    referenceType: {
      type: String,
      enum: ['PURCHASE', 'PAYMENT', 'RETURN', 'MANUAL'],
    },
    referenceId: { type: Schema.Types.ObjectId },
    note: { type: String, trim: true },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, collection: 'supplier_ledger_entries' },
);

supplierLedgerEntrySchema.index({
  businessId: 1,
  supplierId: 1,
  occurredAt: 1,
});

export const SupplierLedgerEntryModel =
  models.SupplierLedgerEntry ??
  model('SupplierLedgerEntry', supplierLedgerEntrySchema);
