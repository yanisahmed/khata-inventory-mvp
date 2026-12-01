import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it, afterAll } from 'vitest';

const execFileAsync = promisify(execFile);

/**
 * The demo seed script.
 *
 * The script must produce a business whose cached balances agree with the
 * ledger — the ledger is authoritative (plan §11.3), so a seeded customer whose
 * cached `balanceP` differs from the ledger sum is a broken seed.
 */

let replSet: MongoMemoryReplSet | null = null;

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
});

async function runSeed(dbName: string, env: Record<string, string> = {}) {
  const uri = replSet!.getUri(dbName);

  return execFileAsync('npx.cmd', ['tsx', 'scripts/seed.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      MONGODB_URI: uri,
      SEED_ALLOW: 'true',
      ...env,
    },
    timeout: 120_000,
    // Windows cannot spawn a .cmd shim without a shell.
    shell: true,
  });
}

describe('seed script', () => {
  it('seeds a demo business whose balances match the ledger', async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const dbName = 'khatadesk-seed-check';
    const { stdout } = await runSeed(dbName);

    expect(stdout).toContain('Seeded the demo business:');

    const connection = await mongoose.createConnection(uri(dbName)).asPromise();

    const customers = await connection
      .collection('customers')
      .find({})
      .toArray();

    expect(customers.length).toBeGreaterThan(0);

    const entries = await connection
      .collection('customer_ledger_entries')
      .find({})
      .toArray();

    // Every customer with an opening balance must carry exactly one OPENING
    // ledger entry, and the cached balance must equal the ledger sum
    // (debit-positive) for every customer.
    for (const customer of customers) {
      const own = entries.filter(
        (entry) => entry.customerId.toString() === customer._id.toString(),
      );

      if (customer.openingBalanceP > 0) {
        expect(own).toHaveLength(1);
        expect(own[0].type).toBe('OPENING');
        expect(own[0].direction).toBe('DEBIT');
      } else {
        expect(own).toHaveLength(0);
      }

      const ledgerBalance = own.reduce(
        (sum, entry) =>
          sum + (entry.direction === 'DEBIT' ? entry.amountP : -entry.amountP),
        0,
      );

      expect(customer.balanceP).toBe(ledgerBalance);
      expect(customer.balanceP).toBe(customer.openingBalanceP);
    }

    // The same invariant holds for suppliers, where the ledger is
    // credit-positive.
    const suppliers = await connection
      .collection('suppliers')
      .find({})
      .toArray();

    const supplierEntries = await connection
      .collection('supplier_ledger_entries')
      .find({})
      .toArray();

    for (const supplier of suppliers) {
      const own = supplierEntries.filter(
        (entry) => entry.supplierId.toString() === supplier._id.toString(),
      );

      if (supplier.openingBalanceP > 0) {
        expect(own).toHaveLength(1);
        expect(own[0].direction).toBe('CREDIT');
      } else {
        expect(own).toHaveLength(0);
      }

      const ledgerBalance = own.reduce(
        (sum, entry) =>
          sum + (entry.direction === 'CREDIT' ? entry.amountP : -entry.amountP),
        0,
      );

      expect(supplier.balanceP).toBe(ledgerBalance);
      expect(supplier.balanceP).toBe(supplier.openingBalanceP);
    }

    // Catalog, stock and team must all be present.
    expect(
      await connection.collection('products').countDocuments(),
    ).toBeGreaterThan(0);
    expect(
      await connection.collection('inventory_balances').countDocuments(),
    ).toBeGreaterThan(0);
    expect(await connection.collection('memberships').countDocuments()).toBe(1);

    // The inventory balance must agree with the opening stock movement.
    const balances = await connection
      .collection('inventory_balances')
      .find({})
      .toArray();

    const movements = await connection
      .collection('stock_movements')
      .find({})
      .toArray();

    for (const balance of balances) {
      const own = movements.filter(
        (movement) => movement.productId.toString() === balance.productId.toString(),
      );

      const movementTotal = own.reduce(
        (sum, movement) => sum + movement.quantityDelta,
        0,
      );

      expect(balance.quantity).toBe(movementTotal);
    }

    await connection.close();
  }, 180_000);

  it('refuses to run without SEED_ALLOW=true', async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const dbName = 'khatadesk-seed-guard';

    await expect(
      execFileAsync('npx.cmd', ['tsx', 'scripts/seed.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          MONGODB_URI: replSet.getUri(dbName),
          SEED_ALLOW: 'false',
        },
        timeout: 120_000,
        shell: true,
      }),
    ).rejects.toThrow();

    // Nothing must have been written.
    const connection = await mongoose.createConnection(uri(dbName)).asPromise();
    expect(await connection.collection('users').countDocuments()).toBe(0);
    await connection.close();
  }, 180_000);
});

function uri(dbName: string): string {
  return replSet!.getUri(dbName);
}
