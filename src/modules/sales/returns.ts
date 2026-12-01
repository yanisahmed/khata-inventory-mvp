import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  adjustCashAccount,
  assertFound,
  findSaleForUpdate,
  getCashAccountsForSale,
  insertPayment,
  listPaymentsForSale,
  updateSaleState,
} from '@/db/repositories/sale.repository';
import { applyStockChange } from '@/modules/inventory/ledger';
import { appendCustomerLedger } from '@/modules/customers/ledger';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { AppContext } from '@/types/domain';

/**
 * Sale void and returns (plan §8.7, §8.9, US-08, US-09).
 *
 * Historical transactions are never deleted — only reversed or voided, always
 * with a reference and an audit entry (plan R10).
 *
 * A void reverses EVERYTHING the sale did: stock comes back, the cash goes
 * back out, the receivable is credited and the sale is marked `VOIDED`. The
 * original rows are retained.
 *
 * A return reverses only the selected lines: stock comes back for the
 * returned quantity, revenue and COGS are reversed at the ORIGINAL line cost,
 * and the customer's receivable is reduced by the returned value.
 */

export const VoidSaleInput = z.object({
  saleId: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
});

export type VoidSaleInput = z.infer<typeof VoidSaleInput>;

export const SaleReturnInput = z.object({
  saleId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive().max(100_000),
      }),
    )
    .min(1)
    .max(50),
  reason: z.string().trim().max(500).optional(),
  /** Refund the customer in cash rather than crediting the khata. */
  refundMethod: z.enum(['CREDIT_NOTE', 'CASH']).default('CREDIT_NOTE'),
  cashAccountId: z.string().min(1).optional(),
});

export type SaleReturnInput = z.infer<typeof SaleReturnInput>;

export interface VoidSaleResult {
  saleId: string;
  status: 'VOIDED';
  restoredCashP: number;
}

export interface SaleReturnResult {
  saleId: string;
  returnedLines: Array<{
    productId: string;
    quantity: number;
    /** The cumulative returned quantity for the line after this return. */
    returnedQuantity: number;
    lineTotalP: number;
    costP: number;
  }>;
  totalReturnedP: number;
  creditNoteP: number;
  refundedCashP: number;
}

/**
 * Void a sale.
 *
 * Only Owner and Manager may do this — the check happens in the server action
 * via the `SALE_VOID` permission (plan §13).
 */
export async function voidSale(
  context: AppContext,
  rawInput: unknown,
): Promise<VoidSaleResult> {
  await connectToDatabase();

  const parsed = VoidSaleInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'A void reason is required.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const { saleId, reason } = parsed.data;

  return withTx(async (session) => {
    const sale = await findSaleForUpdate(context, saleId, session);

    assertFound(sale, 'Sale not found.');

    if (sale.status === 'VOIDED') {
      throw AppError.conflict('This sale has already been voided.');
    }

    // --- Restore the stock for every line --------------------------------
    for (const item of sale.items) {
      await applyStockChange(
        context,
        {
          branchId: String(sale.branchId),
          productId: String(item.productId),
          quantityDelta: item.quantity,
          unitCostP: item.unitCostP,
          type: 'VOID_REVERSAL',
          referenceType: 'SALE',
          referenceId: String(sale._id),
          note: `Void of ${sale.invoiceNumber}`,
        },
        session,
      );
    }

    // --- Reverse the cash -------------------------------------------------
    const payments = await listPaymentsForSale(context, String(sale._id), session);

    let restoredCashP = 0;

    for (const payment of payments) {
      const amountP = payment.amountP;
      restoredCashP += amountP;

      await adjustCashAccount(
        context,
        String(payment.cashAccountId),
        -amountP,
        session,
      );

      // The reversal is recorded as its own payment row — the original is
      // never deleted (plan R10).
      await insertPayment(
        context,
        {
          branchId: String(sale.branchId),
          direction: 'OUT',
          method: payment.method as 'CASH' | 'BANK' | 'MFS',
          provider: payment.provider,
          amountP,
          cashAccountId: String(payment.cashAccountId),
          entityType: 'OTHER',
          referenceType: 'SALE',
          referenceId: String(sale._id),
          referenceNo: `VOID-${sale.invoiceNumber}`,
          note: reason,
        },
        session,
      );
    }

    // --- Credit back the receivable --------------------------------------
    if (sale.dueP > 0 && sale.customerId) {
      await appendCustomerLedger(
        context,
        {
          customerId: String(sale.customerId),
          branchId: String(sale.branchId),
          type: 'CREDIT_NOTE',
          direction: 'CREDIT',
          amountP: sale.dueP,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          note: `Void of ${sale.invoiceNumber}`,
        },
        session,
      );
    }

    // --- Mark the sale as voided ------------------------------------------
    await updateSaleState(
      context,
      String(sale._id),
      {
        status: 'VOIDED',
        voidedAt: new Date(),
        voidReason: reason,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'VOID',
        entityType: 'Sale',
        entityId: String(sale._id),
        summary: `Voided sale ${sale.invoiceNumber} — ${reason}`,
        before: { status: 'COMPLETED', totalP: sale.totals.totalP },
        after: { status: 'VOIDED', restoredCashP },
        branchId: String(sale.branchId),
      },
      session,
    );

    return { saleId: String(sale._id), status: 'VOIDED', restoredCashP };
  });
}

/**
 * Return part or all of a sale.
 *
 * The returned value is credited to the customer's khata (a credit note) or
 * refunded in cash. The cost is reversed at the ORIGINAL line cost, not the
 * current weighted average cost (plan §11.2, US-08 AC-6).
 */
export async function createSaleReturn(
  context: AppContext,
  rawInput: unknown,
): Promise<SaleReturnResult> {
  await connectToDatabase();

  const parsed = SaleReturnInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The return details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const sale = await findSaleForUpdate(context, input.saleId, session);

    assertFound(sale, 'Sale not found.');

    if (sale.status === 'VOIDED') {
      throw AppError.conflict('A voided sale cannot be returned.');
    }

    const returnedLines: SaleReturnResult['returnedLines'] = [];

    for (const requested of input.items) {
      const item = sale.items.find(
        (line) => String(line.productId) === requested.productId,
      );

      if (!item) {
        throw AppError.validation(
          'A returned item is not part of this sale.',
        );
      }

      const remaining = normalizeQuantity(item.quantity - item.returnedQuantity);
      const quantity = normalizeQuantity(requested.quantity);

      if (quantity <= 0) {
        throw AppError.validation('The returned quantity must be positive.');
      }

      if (quantity > remaining) {
        throw AppError.validation(
          `Only ${remaining} of ${item.name} can still be returned.`,
        );
      }

      // --- Restock at the ORIGINAL line cost -----------------------------
      await applyStockChange(
        context,
        {
          branchId: String(sale.branchId),
          productId: String(item.productId),
          quantityDelta: quantity,
          unitCostP: item.unitCostP,
          type: 'SALE_RETURN',
          referenceType: 'RETURN',
          referenceId: String(sale._id),
          note: input.reason ?? `Return from ${sale.invoiceNumber}`,
        },
        session,
      );

      // --- Reverse the revenue proportionally ----------------------------
      const lineTotalP = Math.round((item.lineTotalP / item.quantity) * quantity);
      const costP = Math.round((item.cogsP / item.quantity) * quantity);

      item.returnedQuantity = normalizeQuantity(item.returnedQuantity + quantity);

      returnedLines.push({
        productId: String(item.productId),
        quantity,
        returnedQuantity: item.returnedQuantity,
        lineTotalP,
        costP,
      });
    }

    const totalReturnedP = returnedLines.reduce(
      (sum, line) => sum + line.lineTotalP,
      0,
    );

    // --- Credit the customer or refund the cash --------------------------
    let creditNoteP = 0;
    let refundedCashP = 0;

    if (input.refundMethod === 'CASH') {
      if (!input.cashAccountId) {
        throw AppError.validation(
          'A cash account is required for a cash refund.',
        );
      }

      const accounts = await getCashAccountsForSale(
        context,
        [input.cashAccountId],
        session,
      );

      if (accounts.length === 0) {
        throw AppError.validation('The cash account is not available.');
      }

      await adjustCashAccount(context, input.cashAccountId, -totalReturnedP, session);

      await insertPayment(
        context,
        {
          branchId: String(sale.branchId),
          direction: 'OUT',
          method: 'CASH',
          amountP: totalReturnedP,
          cashAccountId: input.cashAccountId,
          entityType: 'CUSTOMER',
          entityId: sale.customerId ? String(sale.customerId) : undefined,
          referenceType: 'SALE',
          referenceId: String(sale._id),
          referenceNo: `RETURN-${sale.invoiceNumber}`,
          note: input.reason,
        },
        session,
      );

      refundedCashP = totalReturnedP;
    } else if (sale.customerId) {
      // The credit note can only reduce what the customer actually owes.
      // A sale that was paid in cash has no receivable, so the returned
      // value is refunded in cash instead of creating a negative balance
      // (US-08 AC-5).
      const outstandingP = Math.min(sale.dueP, totalReturnedP);
      creditNoteP = outstandingP;

      if (outstandingP > 0) {
        await appendCustomerLedger(
          context,
          {
            customerId: String(sale.customerId),
            branchId: String(sale.branchId),
            type: 'SALE_RETURN',
            direction: 'CREDIT',
            amountP: outstandingP,
            referenceType: 'RETURN',
            referenceId: String(sale._id),
            note: input.reason ?? `Return from ${sale.invoiceNumber}`,
          },
          session,
        );
      }

      // The part that was paid in cash goes back out of the cash account.
      const cashPartP = totalReturnedP - outstandingP;

      if (cashPartP > 0) {
        if (!input.cashAccountId) {
          throw AppError.validation(
            'A cash account is required to refund the amount paid in cash.',
          );
        }

        const accounts = await getCashAccountsForSale(
          context,
          [input.cashAccountId],
          session,
        );

        if (accounts.length === 0) {
          throw AppError.validation('The cash account is not available.');
        }

        await adjustCashAccount(context, input.cashAccountId, -cashPartP, session);

        await insertPayment(
          context,
          {
            branchId: String(sale.branchId),
            direction: 'OUT',
            method: 'CASH',
            amountP: cashPartP,
            cashAccountId: input.cashAccountId,
            entityType: 'CUSTOMER',
            entityId: String(sale.customerId),
            referenceType: 'SALE',
            referenceId: String(sale._id),
            referenceNo: `RETURN-${sale.invoiceNumber}`,
            note: input.reason,
          },
          session,
        );

        refundedCashP = cashPartP;
      }
    } else {
      // A cash sale returned in cash needs an account; a cash sale returned
      // as a credit note has no customer to credit, so it becomes a refund
      // against the cash account.
      if (!input.cashAccountId) {
        throw AppError.validation(
          'A cash account is required to refund a walk-in sale.',
        );
      }

      const accounts = await getCashAccountsForSale(
        context,
        [input.cashAccountId],
        session,
      );

      if (accounts.length === 0) {
        throw AppError.validation('The cash account is not available.');
      }

      await adjustCashAccount(context, input.cashAccountId, -totalReturnedP, session);
      refundedCashP = totalReturnedP;
    }

    // --- Save the updated returned quantities ----------------------------
    await updateSaleState(
      context,
      String(sale._id),
      {
        returnedQuantities: returnedLines.map((line) => ({
          productId: line.productId,
          returnedQuantity: line.returnedQuantity,
        })),
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'RETURN',
        entityType: 'Sale',
        entityId: String(sale._id),
        summary: `Returned ${returnedLines.length} line(s) from ${sale.invoiceNumber} — ${totalReturnedP} poisha`,
        after: {
          totalReturnedP,
          creditNoteP,
          refundedCashP,
          lines: returnedLines,
        },
        branchId: String(sale.branchId),
      },
      session,
    );

    return {
      saleId: String(sale._id),
      returnedLines,
      totalReturnedP,
      creditNoteP,
      refundedCashP,
    };
  });
}
