import mongoose, { type ClientSession } from 'mongoose';
import { connectToDatabase } from './client';

/**
 * Transaction wrapper (plan §14.1).
 *
 * MongoDB's `withTransaction` retries the callback on transient errors, so the
 * callback MUST be idempotent — which is exactly why every write path in this
 * codebase carries an idempotency key.
 */
export async function withTx<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  await connectToDatabase();
  return mongoose.connection.transaction(fn, {
    readConcern: { level: 'snapshot' },
    writeConcern: { w: 'majority' },
    maxCommitTimeMS: 5000,
  });
}

/**
 * Run `fn` inside a transaction when one is available.
 *
 * Used by read paths that must observe a consistent snapshot across several
 * collections (e.g. the dashboard, which mixes sales, payments and stock).
 */
export async function withReadTx<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  await connectToDatabase();
  const session = await mongoose.startSession();
  try {
    let result: T;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        maxCommitTimeMS: 5000,
      },
    );
    return result!;
  } finally {
    await session.endSession();
  }
}

/**
 * True when the deployment supports multi-document transactions.
 *
 * A replica set or sharded cluster is required — MongoDB Atlas provides this
 * (plan D2). The check is deliberately conservative: when in doubt it reports
 * false so callers never rely on a transaction silently not being supported.
 */
export function supportsTransactions(): boolean {
  const client = mongoose.connection.getClient() as unknown as {
    topology?: { description?: { type?: string } };
  } | null;
  const type = client?.topology?.description?.type;
  return type === 'ReplicaSetWithPrimary' || type === 'Sharded';
}

/**
 * A duplicate-key error — used to detect an idempotency replay.
 */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: number }).code === 11000
  );
}
