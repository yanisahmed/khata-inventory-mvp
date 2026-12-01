import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface AuditLogDoc {
  branchId: Types.ObjectId | null;
  actorId: Types.ObjectId;
  actorName: string;
  actorRole: string;
  action:
    | 'CREATE'
    | 'UPDATE'
    | 'DELETE'
    | 'VOID'
    | 'RETURN'
    | 'ADJUSTMENT'
    | 'PAYMENT'
    | 'LOGIN'
    | 'LOGOUT'
    | 'ROLE_CHANGE'
    | 'EXPORT'
    | 'RECONCILE';
  entityType: string;
  entityId?: Types.ObjectId;
  summary: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const auditLogSchema = new Schema<AuditLogDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, default: null, ref: 'Branch' },
    actorId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    action: {
      type: String,
      enum: [
        'CREATE',
        'UPDATE',
        'DELETE',
        'VOID',
        'RETURN',
        'ADJUSTMENT',
        'PAYMENT',
        'LOGIN',
        'LOGOUT',
        'ROLE_CHANGE',
        'EXPORT',
        'RECONCILE',
      ],
      required: true,
    },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId },
    summary: { type: String, required: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    ip: { type: String },
    userAgent: { type: String },
  },
  { timestamps: true, collection: 'audit_logs' },
);

auditLogSchema.index({ businessId: 1, createdAt: -1 });
auditLogSchema.index({ businessId: 1, actorId: 1, createdAt: -1 });
auditLogSchema.index({ businessId: 1, entityType: 1, entityId: 1 });

export const AuditLogModel = models.AuditLog ?? model('AuditLog', auditLogSchema);
