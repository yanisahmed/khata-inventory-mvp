import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface CustomerDoc {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  tags: string[];
  /** Positive means the customer already owes the business this much. */
  openingBalanceP: number;
  /** Null means no limit. */
  creditLimitP: number | null;
  /** Cached outstanding balance â€” only ever written with a ledger entry (plan Â§11.3). */
  balanceP: number;
  status: 'ACTIVE' | 'BLOCKED';
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const customerSchema = new Schema<CustomerDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    notes: { type: String, trim: true },
    tags: { type: [String], default: [] },
    openingBalanceP: { type: Number, default: 0 },
    creditLimitP: { type: Number, default: null, min: 0 },
    balanceP: { type: Number, default: 0 },
    status: { type: String, enum: ['ACTIVE', 'BLOCKED'], default: 'ACTIVE' },
  },
  { timestamps: true, collection: 'customers' },
);

customerSchema.index({ businessId: 1, phone: 1 });
customerSchema.index({ businessId: 1, name: 1 });
customerSchema.index({ businessId: 1, status: 1 });

export const CustomerModel = models.Customer ?? model('Customer', customerSchema);
