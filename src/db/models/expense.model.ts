import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface ExpenseDoc {
  branchId: Types.ObjectId;
  category:
    | 'RENT'
    | 'SALARY'
    | 'UTILITIES'
    | 'TRANSPORT'
    | 'PACKAGING'
    | 'MARKETING'
    | 'MAINTENANCE'
    | 'TAX'
    | 'OTHER';
  /** OPERATING expenses hit estimated net profit; OTHER are recorded separately. */
  classification: 'OPERATING' | 'OTHER';
  amountP: number;
  method: 'CASH' | 'BANK' | 'MFS';
  cashAccountId: Types.ObjectId;
  occurredAt: Date;
  vendor?: string;
  receiptUrl?: string;
  note?: string;
  isVoided: boolean;
  voidReason?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const expenseSchema = new Schema<ExpenseDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    category: {
      type: String,
      enum: [
        'RENT',
        'SALARY',
        'UTILITIES',
        'TRANSPORT',
        'PACKAGING',
        'MARKETING',
        'MAINTENANCE',
        'TAX',
        'OTHER',
      ],
      required: true,
    },
    classification: {
      type: String,
      enum: ['OPERATING', 'OTHER'],
      default: 'OPERATING',
    },
    amountP: { type: Number, required: true },
    method: { type: String, enum: ['CASH', 'BANK', 'MFS'], required: true },
    cashAccountId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: 'CashAccount',
    },
    occurredAt: { type: Date, required: true, default: Date.now },
    vendor: { type: String, trim: true },
    receiptUrl: { type: String },
    note: { type: String, trim: true },
    isVoided: { type: Boolean, default: false },
    voidReason: { type: String, trim: true },
  },
  { timestamps: true, collection: 'expenses' },
);

expenseSchema.index({ businessId: 1, branchId: 1, occurredAt: -1 });
expenseSchema.index({ businessId: 1, category: 1, occurredAt: -1 });

export const ExpenseModel = models.Expense ?? model('Expense', expenseSchema);
