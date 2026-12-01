import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it, afterAll } from 'vitest';

const execFileAsync = promisify(execFile);

/**
 * The ensure-indexes script (plan §14.3).
 *
 * The script must create every declared index — a unique index that arrives
 * after the first write cannot be enforced retroactively.
 */

let replSet: MongoMemoryReplSet | null = null;

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});

describe('ensure-indexes script', () => {
  it('creates every declared index', async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const dbName = 'khatadesk-index-check';

    // The script creates indexes in the database named by MONGODB_URI, so the
    // URI must carry the same database name the assertions read from.
    const uri = replSet.getUri(dbName);

    const { stdout } = await execFileAsync(
      'npx.cmd',
      ['tsx', 'scripts/ensure-indexes.ts'],
      {
        cwd: process.cwd(),
        env: { ...process.env, MONGODB_URI: uri },
        timeout: 120_000,
        // Windows cannot spawn a .cmd shim without a shell.
        shell: true,
      },
    );

    expect(stdout).toContain('All indexes are in place.');

    // Connect independently and confirm the indexes really exist.
    const connection = await mongoose
      .createConnection(uri, { dbName })
      .asPromise();

    const sales = connection.collection('sales');
    const indexNames = (await sales.indexes()).map((index) => index.name);

    // The unique checkout-key index that guards the idempotency guarantee.
    expect(indexNames).toContain('businessId_1_idempotencyKey_1');
    // The unique invoice number index.
    expect(indexNames).toContain('businessId_1_invoiceNumber_1');

    await connection.close();
  }, 180_000);
});
