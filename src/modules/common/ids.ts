import { randomUUID } from 'node:crypto';

/** Generate an idempotency key for a write attempt (plan §14.2). */
export function newIdempotencyKey(): string {
  return randomUUID();
}

/** Generate a short public identifier (receipt numbers, branch codes). */
export function newShortId(length = 10): string {
  return randomUUID().replace(/-/g, '').slice(0, length).toUpperCase();
}

/** True when the value looks like a valid MongoDB ObjectId. */
export function isValidObjectId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-fA-F]{24}$/.test(value)
  );
}
