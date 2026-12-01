import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface CashAccountDoc {
  /** Null means a business-level account (e.g. a mobile wallet). */
  branchId: Types.ObjectId | null;
  name: string;
  type: 'CASH' | 'BANK' | 'MFS';
  provider?: 'BKASH' | 'NAGAD' | 'ROCKET' | 'OTHER';
  balanceP: number;
  openingBalanceP: number;
  isActive: boolean;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const cashAccountSchema = new Schema<CashAccountDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, default: null, ref: 'Branch' },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['CASH', 'BANK', 'MFS'], required: true },
    provider: {
      type: String,
      enum: ['BKASH', 'NAGAD', 'ROCKET', 'OTHER'],
    },
    balanceP: { type: Number, default: 0 },
    openingBalanceP: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'cash_accounts' },
);

cashAccountSchema.index({ businessId: 1, type: 1 });
cashAccountSchema.index({ businessId: 1, branchId: 1 });

export const CashAccountModel =
  models.CashAccount ?? model('CashAccount', cashAccountSchema);
