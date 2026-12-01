import { Types, type ClientSession } from 'mongoose';
import { AuditLogModel, type AuditLogDoc } from '../models/audit-log.model';
import { UserModel } from '../models/user.model';
import type { AppContext, AuditAction } from '@/types/domain';

/**
 * Audit log repository (plan §9, §15.1).
 *
 * The log is append-only — there is no update or delete path. Every sensitive
 * action (void, adjustment, payment, write-off, role change, export) writes
 * an entry inside the same transaction as the change, so the audit trail can
 * never disagree with the data (AC-15).
 */

export interface AuditEntry {
  action: AuditAction;
  entityType: string;
  entityId?: string;
  summary: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  branchId?: string;
  ip?: string;
  userAgent?: string;
}

export async function writeAuditLog(
  context: AppContext,
  entry: AuditEntry,
  session?: ClientSession,
): Promise<string> {
  const actorName = await resolveActorName(context.userId, session);

  const [log] = await AuditLogModel.create(
    [
      {
        branchId: entry.branchId
          ? new Types.ObjectId(entry.branchId)
          : null,
        actorId: new Types.ObjectId(context.userId),
        actorName,
        actorRole: context.role,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId
          ? new Types.ObjectId(entry.entityId)
          : undefined,
        summary: entry.summary,
        before: entry.before,
        after: entry.after,
        ip: entry.ip,
        userAgent: entry.userAgent,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    { session },
  );

  return String(log._id);
}

export interface AuditListFilter {
  actorId?: string;
  action?: AuditAction;
  entityType?: string;
  from?: Date;
  to?: Date;
}

/** The audit trail, newest first. */
export async function listAuditLogs(
  context: AppContext,
  filter: AuditListFilter = {},
  limit = 200,
): Promise<AuditLogDoc[]> {
  const query: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
    deletedAt: null,
  };

  if (filter.actorId) {
    query.actorId = new Types.ObjectId(filter.actorId);
  }
  if (filter.action) {
    query.action = filter.action;
  }
  if (filter.entityType) {
    query.entityType = filter.entityType;
  }
  if (filter.from || filter.to) {
    query.createdAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    };
  }

  return AuditLogModel.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean()
    .exec() as unknown as Promise<AuditLogDoc[]>;
}

/** Resolve the acting user's display name for the audit entry. */
async function resolveActorName(
  userId: string,
  session?: ClientSession,
): Promise<string> {
  const user = await UserModel.findById(userId)
    .select('name')
    .session(session ?? null)
    .lean()
    .exec();
  return user?.name ?? 'Unknown';
}
