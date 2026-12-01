import {
  writeAuditLog,
  listAuditLogs,
  type AuditEntry,
  type AuditListFilter,
} from '@/db/repositories/audit.repository';
import type { AppContext, AuditAction } from '@/types/domain';

/**
 * Audit log domain API (plan §9, §15.1).
 *
 * The append-only primitives live in
 * `src/db/repositories/audit.repository.ts`; this module is the domain-facing
 * API over them.
 */

export type { AuditEntry, AuditListFilter };

/** Write an audit entry. Called inside the transaction of the change it records. */
export async function recordAudit(
  context: AppContext,
  entry: AuditEntry,
  session?: Parameters<typeof writeAuditLog>[2],
): Promise<string> {
  return writeAuditLog(context, entry, session);
}

/** The audit trail, newest first. */
export async function listAudit(
  context: AppContext,
  filter: AuditListFilter = {},
  limit = 200,
): ReturnType<typeof listAuditLogs> {
  return listAuditLogs(context, filter, limit);
}

export type { AuditAction };
