import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface BranchDoc {
  _id: Types.ObjectId;
  name: string;
  code: string;
  addressLine?: string;
  phone?: string;
  isDefault: boolean;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const branchSchema = new Schema<BranchDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    addressLine: { type: String, trim: true },
    phone: { type: String, trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'branches' },
);

branchSchema.index({ businessId: 1, code: 1 }, { unique: true });

export const BranchModel = models.Branch ?? model('Branch', branchSchema);
