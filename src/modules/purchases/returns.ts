import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  findPurchase,
  updatePurchaseState,
  assertPurchaseFound,
} from '@/db/repositories/purchase.repository';
import {
  insertPayment,
  adjustCashAccount,
  getCashAccountsForSale,
} from '@/db/repositories/sale.repository';
import { appendSupplierLedger } from '@/modules/suppliers/ledger';
import { applyStockChange } from '@/modules/inventory/ledger';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { roundHalfUp } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { AppContext } from '@/types/domain';

/**
 * Purchase returns and supplier payments (plan §8.6, §11.4, US-10, M17, M18).
 *
 * A purchase return sends stock back to the supplier and reduces what the
 * business owes. A supplier payment reduces the payable and takes the money
 * out of the cash account; an overpayment becomes a supplier advance (a
 * credit balance), never a negative payable.
 *
 * Historical records are never deleted — returns and payments are appended to
 * the supplier ledger and referenced from the purchase (plan R10).
 */

export const PurchaseReturnInput = z.object({
  purchaseId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive().max(100_000),
      }),
    )
    .min(1)
    .max(50),
  reason: z.string().trim().min(3).max(500),
});

export type PurchaseReturnInput = z.infer<typeof PurchaseReturnInput>;

export interface PurchaseReturnResult {
  purchaseId: string;
  returnedLines: Array<{
    productId: string;
    quantity: number;
    quantityReturned: number;
    valueP: number;
  }>;
  totalReturnedP: number;
  /** The amount credited back against the payable. */
  payableReductionP: number;
  /** The part refunded in cash because the payable was already settled. */
  refundedCashP: number;
}

/**
 * Return purchased goods to the supplier.
 *
 * Stock is reduced, and the returned value is credited against the payable.
 * When the payable has already been settled, the excess is refunded in cash
 * rather than creating a negative payable (plan §8.6, §11.4).
 */
export async function recordPurchaseReturn(
  context: AppContext,
  rawInput: unknown,
): Promise<PurchaseReturnResult> {
  await connectToDatabase();

  const parsed = PurchaseReturnInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The return details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const purchase = await findPurchase(context, input.purchaseId, session);

    assertPurchaseFound(purchase);

    if (purchase.status === 'CANCELLED') {
      throw AppError.conflict('This purchase order was cancelled.');
    }

    const lineByProduct = new Map(
      purchase.items.map((item) => [String(item.productId), item]),
    );

    const returnedLines: PurchaseReturnResult['returnedLines'] = [];
    let totalReturnedP = 0;

    for (const requested of input.items) {
      const item = lineByProduct.get(requested.productId);

      if (!item) {
        throw AppError.validation(
          'A returned product is not part of this purchase order.',
        );
      }

      const received = normalizeQuantity(item.quantityReceived);
      const alreadyReturned = normalizeQuantity(item.quantityReturned);
      const remaining = normalizeQuantity(received - alreadyReturned);
      const quantity = normalizeQuantity(requested.quantity);

      if (quantity <= 0) {
        throw AppError.validation('The returned quantity must be positive.');
      }

      if (quantity > remaining) {
        throw AppError.validation(
          `Only ${remaining} of ${item.name} can still be returned.`,
        );
      }

      // --- Send the stock back at the ORIGINAL purchase cost --------------
      await applyStockChange(
        context,
        {
          branchId: String(purchase.branchId),
          productId: item.productId.toString(),
          quantityDelta: -quantity,
          unitCostP: item.unitCostP,
          type: 'PURCHASE_RETURN',
          referenceType: 'RETURN',
          referenceId: String(purchase._id),
          note: input.reason,
        },
        session,
      );

      const valueP = roundHalfUp(quantity * item.unitCostP);
      totalReturnedP += valueP;

      const quantityReturned = normalizeQuantity(alreadyReturned + quantity);

      returnedLines.push({
        productId: item.productId.toString(),
        quantity,
        quantityReturned,
        valueP,
      });
    }

    // --- Credit the payable ----------------------------------------------
    // The returned value can only reduce what is actually owed. Any excess
    // beyond the outstanding payable is refunded in cash.
    const outstandingPayableP = Math.max(0, purchase.dueP);
    const payableReductionP = Math.min(outstandingPayableP, totalReturnedP);
    const refundedCashP = totalReturnedP - payableReductionP;

    if (payableReductionP > 0) {
      await appendSupplierLedger(
        context,
        {
          supplierId: String(purchase.supplierId),
          branchId: String(purchase.branchId),
          type: 'PURCHASE_RETURN',
          direction: 'DEBIT',
          amountP: payableReductionP,
          referenceType: 'RETURN',
          referenceId: String(purchase._id),
          note: input.reason,
        },
        session,
      );
    }

    if (refundedCashP > 0) {
      const cashAccountId = purchase.branchId
        ? await findBranchCashAccount(context, purchase.branchId.toString(), session)
        : null;

      if (!cashAccountId) {
        throw AppError.validation(
          'A cash account is required to refund the settled amount.',
        );
      }

      await adjustCashAccount(context, cashAccountId, refundedCashP, session);

      await insertPayment(
        context,
        {
          branchId: String(purchase.branchId),
          direction: 'IN',
          method: 'CASH',
          amountP: refundedCashP,
          cashAccountId,
          entityType: 'SUPPLIER',
          entityId: String(purchase.supplierId),
          referenceType: 'PURCHASE',
          referenceId: String(purchase._id),
          referenceNo: `PRETURN-${purchase.purchaseOrderNumber}`,
          note: input.reason,
        },
        session,
      );
    }

    // --- Save the updated returned quantities and the new payable ---------
    await updatePurchaseState(
      context,
      String(purchase._id),
      {
        items: returnedLines.map((line) => ({
          productId: line.productId,
          quantityReceived: normalizeQuantity(
            lineByProduct.get(line.productId)!.quantityReceived,
          ),
          quantityReturned: line.quantityReturned,
        })),
        dueP: Math.max(0, purchase.dueP - payableReductionP),
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'RETURN',
        entityType: 'Purchase',
        entityId: String(purchase._id),
        summary: `Returned ${returnedLines.length} line(s) on ${purchase.purchaseOrderNumber} — ${totalReturnedP} poisha`,
        after: { totalReturnedP, payableReductionP, refundedCashP },
        branchId: String(purchase.branchId),
      },
      session,
    );

    return {
      purchaseId: String(purchase._id),
      returnedLines,
      totalReturnedP,
      payableReductionP,
      refundedCashP,
    };
  });
}

export const SupplierPaymentInput = z.object({
  supplierId: z.string().min(1),
  amountP: z.number().int().positive(),
  method: z.enum(['CASH', 'BANK', 'MFS']),
  provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
  cashAccountId: z.string().min(1),
  branchId: z.string().min(1),
  referenceNo: z.string().max(64).optional(),
  note: z.string().max(500).optional(),
});

export type SupplierPaymentInput = z.infer<typeof SupplierPaymentInput>;

export interface SupplierPaymentResult {
  supplierId: string;
  amountP: number;
  /** The payable that was settled by this payment. */
  payableSettledP: number;
  /** The part that became an advance (a credit balance with the supplier). */
  advanceP: number;
  balanceAfterP: number;
}

/**
 * Record a payment to a supplier.
 *
 * The payment reduces the payable and takes the money out of the cash account
 * (plan R4). When the payment exceeds the payable, the excess is recorded as
 * an advance — the supplier balance goes negative, which the UI presents as a
 * distinct "advance" figure rather than a negative payable (plan §11.4).
 */
export async function recordSupplierPayment(
  context: AppContext,
  rawInput: unknown,
): Promise<SupplierPaymentResult> {
  await connectToDatabase();

  const parsed = SupplierPaymentInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The payment details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const supplier = await findSupplierForPayment(context, input.supplierId, session);

    if (!supplier) {
      throw AppError.notFound('Supplier not found.');
    }

    const accounts = await getCashAccountsForSale(
      context,
      [input.cashAccountId],
      session,
    );

    if (accounts.length !== 1) {
      throw AppError.validation('The payment account is unavailable.');
    }

    // --- Money leaves the business ----------------------------------------
    await insertPayment(
      context,
      {
        branchId: input.branchId,
        direction: 'OUT',
        method: input.method,
        provider: input.provider,
        amountP: input.amountP,
        cashAccountId: input.cashAccountId,
        entityType: 'SUPPLIER',
        entityId: input.supplierId,
        referenceType: 'MANUAL',
        referenceNo: input.referenceNo,
        note: input.note,
      },
      session,
    );

    await adjustCashAccount(context, input.cashAccountId, -input.amountP, session);

    // --- The payable goes down ---------------------------------------------
    const ledger = await appendSupplierLedger(
      context,
      {
        supplierId: input.supplierId,
        branchId: input.branchId,
        type: 'PURCHASE_PAYMENT',
        direction: 'DEBIT',
        amountP: input.amountP,
        referenceType: 'PAYMENT',
        note: input.referenceNo
          ? `${input.note ?? 'Supplier payment'} (${input.referenceNo})`
          : input.note,
      },
      session,
    );

    // The outstanding payable before this payment, capped at the amount paid.
    const payableSettledP = Math.min(
      Math.max(0, supplier.balanceP),
      input.amountP,
    );
    const advanceP = input.amountP - payableSettledP;

    await recordAudit(
      context,
      {
        action: 'PAYMENT',
        entityType: 'Supplier',
        entityId: input.supplierId,
        summary: `Paid supplier ${supplier.name} — ${input.amountP} poisha`,
        after: {
          amountP: input.amountP,
          payableSettledP,
          advanceP,
          balanceAfterP: ledger.balanceAfterP,
        },
        branchId: input.branchId,
      },
      session,
    );

    return {
      supplierId: input.supplierId,
      amountP: input.amountP,
      payableSettledP,
      advanceP,
      balanceAfterP: ledger.balanceAfterP,
    };
  });
}

/** The supplier for a payment, loaded inside the transaction. */
async function findSupplierForPayment(
  context: AppContext,
  supplierId: string,
  session: Parameters<typeof findPurchase>[2],
) {
  const { findSupplier } = await import('@/db/repositories/supplier.repository');
  return findSupplier(context, supplierId, session);
}

/** The cash account attached to a branch, for refunds that need one. */
async function findBranchCashAccount(
  context: AppContext,
  branchId: string,
  session: Parameters<typeof findPurchase>[2],
): Promise<string | null> {
  const { CashAccountModel } = await import('@/db/models/cash-account.model');
  const { Types } = await import('mongoose');

  const account = await CashAccountModel.findOne({
    businessId: new Types.ObjectId(context.businessId),
    branchId: new Types.ObjectId(branchId),
    type: 'CASH',
    isActive: true,
    deletedAt: null,
  })
    .session(session ?? null)
    .select('_id')
    .lean()
    .exec();

  return account ? String(account._id) : null;
}
