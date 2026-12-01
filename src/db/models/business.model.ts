import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface BusinessDoc {
  _id: Types.ObjectId;
  name: string;
  type: 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTION' | 'SERVICE';
  addressLine?: string;
  city?: string;
  postalCode?: string;
  country: string;
  phone?: string;
  email?: string;
  logoUrl?: string;
  logoPublicId?: string;
  currency: string;
  taxRateBps: number;
  taxInclusive: boolean;
  fiscalYearStartMonth: number;
  creditLimitEnabled: boolean;
  lowStockNotificationsEnabled: boolean;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const businessSchema = new Schema<BusinessDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['RETAIL', 'WHOLESALE', 'DISTRIBUTION', 'SERVICE'],
      default: 'RETAIL',
    },
    addressLine: { type: String, trim: true },
    city: { type: String, trim: true },
    postalCode: { type: String, trim: true },
    country: { type: String, default: 'BD' },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    logoUrl: { type: String },
    logoPublicId: { type: String },
    // Single active currency in the MVP (plan D3); kept as a field for Phase 2.
    currency: { type: String, default: 'BDT' },
    // Tax rate in basis points â€” 500 means 5%.
    taxRateBps: { type: Number, default: 0, min: 0, max: 10000 },
    taxInclusive: { type: Boolean, default: false },
    fiscalYearStartMonth: { type: Number, default: 1, min: 1, max: 12 },
    // Warn (default) vs hard-block when a credit sale exceeds a limit (U2).
    creditLimitEnabled: { type: Boolean, default: true },
    lowStockNotificationsEnabled: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'businesses' },
);

businessSchema.index({ createdBy: 1 });

export const BusinessModel = models.Business ?? model('Business', businessSchema);
