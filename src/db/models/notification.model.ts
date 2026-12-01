import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface NotificationDoc {
  branchId: Types.ObjectId | null;
  userId: Types.ObjectId;
  type: 'LOW_STOCK' | 'CREDIT_OVERDUE' | 'SUPPLIER_DUE' | 'SYSTEM';
  title: string;
  body: string;
  link?: string;
  entityType?: string;
  entityId?: Types.ObjectId;
  readAt: Date | null;
  /** Prevents the same alert being recreated on every run. */
  dedupeKey?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const notificationSchema = new Schema<NotificationDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, default: null, ref: 'Branch' },
    userId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
    type: {
      type: String,
      enum: ['LOW_STOCK', 'CREDIT_OVERDUE', 'SUPPLIER_DUE', 'SYSTEM'],
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    link: { type: String },
    entityType: { type: String },
    entityId: { type: Schema.Types.ObjectId },
    readAt: { type: Date, default: null },
    dedupeKey: { type: String },
  },
  { timestamps: true, collection: 'notifications' },
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index(
  { businessId: 1, dedupeKey: 1 },
  { unique: true, sparse: true },
);

export const NotificationModel =
  models.Notification ?? model('Notification', notificationSchema);
