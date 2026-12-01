import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  customerRepository,
  insertCustomer,
  updateCustomerFields,
} from '@/db/repositories/customer.repository';
import { insertPayment, adjustCashAccount } from '@/db/repositories/sale.repository';
import { findCashAccount } from '@/db/repositories/payment.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Customer profile management (plan §10.2, §11.3, US-04, US-05).
 *
 * A customer's balance is never edited directly — it only moves through the
 * ledger. The opening balance is recorded as an `OPENING` ledger entry so the
 * reconciliation check can verify the cached balance (plan §11.3).
 */

export const CreateCustomerInput = z.object({
  name: z.string().trim().min(1, 'The customer name is required').max(120),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  tags: z.array(z.string().trim().max(40)).max(20).default([]),
  /** Positive means the customer already owes the business this much. */
  openingBalanceP: z.number().int().min(0).default(0),
  /** Null means no limit. */
  creditLimitP: z.number().int().min(0).nullable().default(null),
});

export type CreateCustomerInput = z.infer<typeof CreateCustomerInput>;

export const UpdateCustomerInput = CreateCustomerInput.partial().extend({
  status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
});

export type UpdateCustomerInput = z.infer<typeof UpdateCustomerInput>;

/**
 * Record a payment against a customer's khata.
 *
 * The payment raises the cash account and credits the ledger in the same
 * transaction, so the money and the balance can never disagree.
 */
export const RecordCustomerPaymentInput = z.object({
  customerId: z.string().min(1),
  branchId: z.string().min(1),
  cashAccountId: z.string().min(1),
  method: z.enum(['CASH', 'BANK', 'MFS']),
  provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
  amountP: z.number().int().positive(),
  referenceNo: z.string().trim().max(64).optional(),
  note: z.string().trim().max(500).optional(),
  occurredAt: z.coerce.date().optional(),
});

export type RecordCustomerPaymentInput = z.infer<
  typeof RecordCustomerPaymentInput
>;

/** Write off part or all of a customer's outstanding balance. */
export const WriteOffCustomerInput = z.object({
  customerId: z.string().min(1),
  amountP: z.number().int().positive(),
  reason: z.string().trim().min(3, 'A reason is required.').max(500),
});

export type WriteOffCustomerInput = z.infer<typeof WriteOffCustomerInput>;

export interface CreatedCustomer {
  customerId: string;
  name: string;
  balanceP: number;
}

/** Create a customer. */
export async function createCustomer(
  context: AppContext,
  rawInput: unknown,
): Promise<CreatedCustomer> {
  await connectToDatabase();

  const parsed = CreateCustomerInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The customer details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const customer = await insertCustomer(
      context,
      {
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        notes: input.notes,
        tags: input.tags,
        openingBalanceP: input.openingBalanceP,
        creditLimitP: input.creditLimitP,
        status: 'ACTIVE',
      },
      session,
    );

    if (input.openingBalanceP > 0) {
      const { appendCustomerLedgerEntry } = await import(
        '@/db/repositories/customer-ledger.repository'
      );

      await appendCustomerLedgerEntry(
        context,
        {
          customerId: String(customer._id),
          type: 'OPENING',
          direction: 'DEBIT',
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
        entityType: 'Customer',
        entityId: String(customer._id),
        summary: `Customer ${input.name} created`,
        after: { name: input.name, openingBalanceP: input.openingBalanceP },
      },
      session,
    );

    // Read the balance back — the OPENING ledger entry is what establishes it.
    const created = await customerRepository.findById(
      context,
      String(customer._id),
      { session },
    );

    return {
      customerId: String(customer._id),
      name: customer.name,
      balanceP: created?.balanceP ?? 0,
    };
  });
}

/**
 * Update a customer profile.
 *
 * The balance is never part of the update — it moves only through the ledger.
 */
export async function updateCustomer(
  context: AppContext,
  customerId: string,
  rawInput: unknown,
): Promise<CreatedCustomer> {
  await connectToDatabase();

  const parsed = UpdateCustomerInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The customer details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const existing = await customerRepository.findById(context, customerId);
  if (!existing) {
    throw AppError.notFound('Customer not found.');
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.email !== undefined) update.email = input.email;
  if (input.address !== undefined) update.address = input.address;
  if (input.notes !== undefined) update.notes = input.notes;
  if (input.tags !== undefined) update.tags = input.tags;
  if (input.creditLimitP !== undefined) update.creditLimitP = input.creditLimitP;
  if (input.status !== undefined) update.status = input.status;

  await updateCustomerFields(context, customerId, update);

  const updated = await customerRepository.findById(context, customerId);
  if (!updated) {
    throw AppError.notFound('Customer not found.');
  }

  await recordAudit(context, {
    action: 'UPDATE',
    entityType: 'Customer',
    entityId: customerId,
    summary: `Customer ${updated.name} updated`,
    after: { ...update },
  });

  return {
    customerId: String(updated._id),
    name: updated.name,
    balanceP: updated.balanceP,
  };
}

/**
 * Record a payment received from a customer.
 *
 * The money lands in the cash account and the customer's balance drops by the
 * same amount — both writes share one transaction.
 */
export async function recordCustomerPayment(
  context: AppContext,
  rawInput: unknown,
): Promise<{ paymentId: string; balanceAfterP: number }> {
  await connectToDatabase();

  const parsed = RecordCustomerPaymentInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The payment details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const customer = await customerRepository.findById(
      context,
      input.customerId,
      { session },
    );

    if (!customer) {
      throw AppError.notFound('Customer not found.');
    }

    const account = await findCashAccount(context, input.cashAccountId, session);

    if (!account) {
      throw AppError.notFound('Cash account not found.');
    }

    if (!account.isActive) {
      throw AppError.validation('This cash account is not active.');
    }

    if (input.amountP > customer.balanceP) {
      throw AppError.validation(
        'The payment is larger than the outstanding balance.',
        { amountP: ['The payment exceeds the outstanding balance.'] },
      );
    }

    const payment = await insertPayment(
      context,
      {
        branchId: input.branchId,
        direction: 'IN',
        method: input.method,
        provider: input.provider,
        amountP: input.amountP,
        cashAccountId: input.cashAccountId,
        entityType: 'CUSTOMER',
        entityId: input.customerId,
        // The payment is not tied to a sale or a purchase — the khata entry
        // carries the reference.
        referenceType: 'MANUAL',
        referenceNo: input.referenceNo,
        occurredAt: input.occurredAt,
        note: input.note,
      },
      session,
    );

    await adjustCashAccount(context, input.cashAccountId, input.amountP, session);

    const { appendCustomerLedgerEntry } = await import(
      '@/db/repositories/customer-ledger.repository'
    );

    const ledger = await appendCustomerLedgerEntry(
      context,
      {
        customerId: input.customerId,
        branchId: input.branchId,
        type: 'PAYMENT',
        // A payment reduces what the customer owes.
        direction: 'CREDIT',
        amountP: input.amountP,
        referenceType: 'PAYMENT',
        referenceId: String(payment._id),
        note: input.note,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'PAYMENT',
        entityType: 'Customer',
        entityId: input.customerId,
        summary: `Payment of ${input.amountP} poisha received from ${customer.name}`,
        before: { balanceP: customer.balanceP },
        after: { balanceP: ledger.balanceAfterP },
        branchId: input.branchId,
      },
      session,
    );

    return {
      paymentId: String(payment._id),
      balanceAfterP: ledger.balanceAfterP,
    };
  });
}

/**
 * Write off bad debt.
 *
 * The write-off reduces the balance through a ledger entry — the money is
 * never simply deleted from the figure.
 */
export async function writeOffCustomerBalance(
  context: AppContext,
  rawInput: unknown,
): Promise<{ balanceAfterP: number }> {
  await connectToDatabase();

  const parsed = WriteOffCustomerInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The write-off details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const customer = await customerRepository.findById(
      context,
      input.customerId,
      { session },
    );

    if (!customer) {
      throw AppError.notFound('Customer not found.');
    }

    if (input.amountP > customer.balanceP) {
      throw AppError.validation(
        'The write-off is larger than the outstanding balance.',
        { amountP: ['The write-off exceeds the outstanding balance.'] },
      );
    }

    const { appendCustomerLedgerEntry } = await import(
      '@/db/repositories/customer-ledger.repository'
    );

    const ledger = await appendCustomerLedgerEntry(
      context,
      {
        customerId: input.customerId,
        type: 'WRITE_OFF',
        direction: 'CREDIT',
        amountP: input.amountP,
        referenceType: 'MANUAL',
        note: input.reason,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'ADJUSTMENT',
        entityType: 'Customer',
        entityId: input.customerId,
        summary: `Wrote off ${input.amountP} poisha from ${customer.name} — ${input.reason}`,
        before: { balanceP: customer.balanceP },
        after: { balanceP: ledger.balanceAfterP, reason: input.reason },
      },
      session,
    );

    return { balanceAfterP: ledger.balanceAfterP };
  });
}

/** The customers of the business. */
export async function listCustomerAccounts(
  context: AppContext,
  filter: { status?: 'ACTIVE' | 'BLOCKED'; search?: string } = {},
): ReturnType<typeof customerRepository.list> {
  return customerRepository.list(context, filter);
}

/** A single customer. */
export async function getCustomerAccount(
  context: AppContext,
  customerId: string,
): ReturnType<typeof customerRepository.findById> {
  return customerRepository.findById(context, customerId);
}
