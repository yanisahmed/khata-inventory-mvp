import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  insertSupplier,
  findSupplier,
  listSuppliers,
  reconcileSupplierBalance,
} from '@/db/repositories/supplier.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Supplier profile management (plan §10.2, §11.4).
 *
 * A supplier's payable is never edited directly — it only moves through the
 * ledger. The opening balance is recorded as an `OPENING` ledger entry so
 * the reconciliation check can verify the cached balance (plan §11.4).
 */

export const CreateSupplierInput = z.object({
  name: z.string().trim().min(1, 'The supplier name is required').max(120),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  /** Positive means the business already owes this supplier. */
  openingBalanceP: z.number().int().min(0).default(0),
});

export type CreateSupplierInput = z.infer<typeof CreateSupplierInput>;

export interface CreatedSupplier {
  supplierId: string;
  name: string;
  balanceP: number;
}

/**
 * Create a supplier.
 *
 * When an opening balance is given it is written to the ledger as an
 * `OPENING` entry, so the balance can always be recomputed from the ledger.
 */
export async function createSupplier(
  context: AppContext,
  rawInput: unknown,
): Promise<CreatedSupplier> {
  await connectToDatabase();

  const parsed = CreateSupplierInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The supplier details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const supplier = await insertSupplier(
      context,
      {
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        notes: input.notes,
        openingBalanceP: input.openingBalanceP,
      },
      session,
    );

    if (input.openingBalanceP > 0) {
      const { appendSupplierLedgerEntry } = await import(
        '@/db/repositories/supplier.repository'
      );

      await appendSupplierLedgerEntry(
        context,
        {
          supplierId: String(supplier._id),
          type: 'OPENING',
          direction: 'CREDIT',
          amountP: input.openingBalanceP,
          referenceType: 'MANUAL',
          note: 'Opening balance',
        },
        session,
      );
    }

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'Supplier',
        entityId: String(supplier._id),
        summary: `Supplier ${input.name} created`,
        after: { name: input.name, openingBalanceP: input.openingBalanceP },
      },
      session,
    );

    // Read the balance back — the OPENING ledger entry is what establishes it.
    const created = await findSupplier(context, String(supplier._id), session);

    return {
      supplierId: String(supplier._id),
      name: supplier.name,
      balanceP: created?.balanceP ?? 0,
    };
  });
}

/** The suppliers of the business. */
export async function listSupplierAccounts(
  context: AppContext,
  filter: { status?: 'ACTIVE' | 'BLOCKED'; search?: string } = {},
): ReturnType<typeof listSuppliers> {
  return listSuppliers(context, filter);
}

/** A single supplier. */
export async function getSupplierAccount(
  context: AppContext,
  supplierId: string,
): ReturnType<typeof findSupplier> {
  return findSupplier(context, supplierId);
}

/**
 * Compare the cached supplier balance with the sum of the ledger entries.
 * A non-zero drift means a write escaped the transaction.
 */
export async function reconcileSupplierAccount(
  context: AppContext,
  supplierId: string,
): Promise<{ cachedP: number; computedP: number; driftP: number }> {
  return reconcileSupplierBalance(context, supplierId);
}
