import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface MembershipDoc {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  userId: Types.ObjectId;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'INVENTORY';
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  branchIds: Types.ObjectId[];
  invitedBy: Types.ObjectId;
  joinedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const membershipSchema = new Schema<MembershipDoc>(
  {
    ...baseFields,
    userId: { type: Schema.Types.ObjectId, required: true, ref: 'User', index: true },
    role: {
      type: String,
      enum: ['OWNER', 'MANAGER', 'CASHIER', 'INVENTORY'],
      required: true,
    },
    status: {
      type: String,
      enum: ['INVITED', 'ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
    },
    branchIds: { type: [Schema.Types.ObjectId], default: [] },
    invitedBy: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
    joinedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'memberships' },
);


// One membership per user per business. `businessId` is already indexed by
// the shared base fields, so no separate index is declared here.
membershipSchema.index({ userId: 1, businessId: 1 }, { unique: true });

export const MembershipModel =
  models.Membership ?? model('Membership', membershipSchema);
