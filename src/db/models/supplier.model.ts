import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface SupplierDoc {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  /** Positive means the business already owes this supplier. */
  openingBalanceP: number;
  /** Cached payable balance â€” only written with a ledger entry (plan Â§11.4). */
  balanceP: number;
  status: 'ACTIVE' | 'BLOCKED';
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const supplierSchema = new Schema<SupplierDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    notes: { type: String, trim: true },
    openingBalanceP: { type: Number, default: 0 },
    balanceP: { type: Number, default: 0 },
    status: { type: String, enum: ['ACTIVE', 'BLOCKED'], default: 'ACTIVE' },
  },
  { timestamps: true, collection: 'suppliers' },
);

supplierSchema.index({ businessId: 1, phone: 1 });
supplierSchema.index({ businessId: 1, name: 1 });
supplierSchema.index({ businessId: 1, status: 1 });

export const SupplierModel = models.Supplier ?? model('Supplier', supplierSchema);
