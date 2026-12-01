import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  insertPurchase,
  findPurchase,
  listPurchases,
  nextPurchaseOrderNumber,
  updatePurchaseState,
  assertPurchaseFound,
  type PurchaseListFilter,
} from '@/db/repositories/purchase.repository';
import {
  insertPayment,
  adjustCashAccount,
  getCashAccountsForSale,
  getBusinessSettings,
  getProductsForSale,
} from '@/db/repositories/sale.repository';
import { appendSupplierLedger } from '@/modules/suppliers/ledger';
import { applyStockChange } from '@/modules/inventory/ledger';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { roundHalfUp } from '@/modules/common/money';
import { normalizeQuantity } from '@/modules/common/quantity';
import type { AppContext } from '@/types/domain';

/**
 * Purchase orders and receipts (plan §8.5, §8.6, US-06, US-10).
 *
 * Receiving a purchase runs inside one transaction:
 *   stock IN + WAC update → purchase state → supplier ledger → payments
 *   → cash balances → audit log
 *
 * If any step fails the whole transaction aborts, so stock, the payable and
 * the purchase record can never disagree.
 */

export const CreatePurchaseInput = z.object({
  branchId: z.string().min(1),
  supplierId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive().max(100_000),
        unitCostP: z.number().int().nonnegative(),
        taxRateBps: z.number().int().min(0).max(10_000).default(0),
      }),
    )
    .min(1)
    .max(50),
  supplierInvoiceNo: z.string().max(64).optional(),
  expectedAt: z.coerce.date().nullable().optional(),
  note: z.string().max(500).optional(),
});

export type CreatePurchaseInput = z.infer<typeof CreatePurchaseInput>;

export interface CreatedPurchase {
  purchaseId: string;
  purchaseOrderNumber: string;
  totalP: number;
  status: 'DRAFT' | 'PARTIAL' | 'RECEIVED';
}

/**
 * Create a purchase order in DRAFT status.
 *
 * The order records the intent; stock only changes when the goods are
 * received (plan §8.5).
 */
export async function createPurchase(
  context: AppContext,
  rawInput: unknown,
): Promise<CreatedPurchase> {
  await connectToDatabase();

  const parsed = CreatePurchaseInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The purchase details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  return withTx(async (session) => {
    const supplier = await findSupplierForPurchase(context, input.supplierId, session);

    if (!supplier) {
      throw AppError.notFound('Supplier not found.');
    }

    const business = await getBusinessSettings(context, session);

    if (!business) {
      throw AppError.notFound('Business not found.');
    }

    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await getProductsForSale(context, productIds, session);

    if (products.length !== productIds.length) {
      throw AppError.validation('One or more products are unavailable.');
    }

    const productById = new Map(
      products.map((product) => [String(product._id), product]),
    );

    const lines = input.items.map((item) => {
      const product = productById.get(item.productId)!;
      const taxRateBps = item.taxRateBps || business.taxRateBps;
      const lineSubtotalP = roundHalfUp(item.quantity * item.unitCostP);
      const taxP = roundHalfUp((lineSubtotalP * taxRateBps) / 10_000);

      return {
        productId: item.productId,
        name: product.name,
        sku: product.sku,
        quantityOrdered: normalizeQuantity(item.quantity),
        unitCostP: item.unitCostP,
        taxRateBps,
        taxP,
        lineTotalP: lineSubtotalP + taxP,
      };
    });

    const subtotalP = lines.reduce((sum, line) => sum + line.lineTotalP, 0);
    const taxP = lines.reduce((sum, line) => sum + line.taxP, 0);

    const purchaseOrderNumber = await nextPurchaseOrderNumber(context, session);

    const purchase = await insertPurchase(
      context,
      {
        branchId: input.branchId,
        purchaseOrderNumber,
        supplierId: input.supplierId,
        supplierNameSnapshot: supplier.name,
        status: 'DRAFT',
        items: lines,
        totals: { subtotalP, discountP: 0, taxP, totalP: subtotalP },
        paidP: 0,
        dueP: 0,
        supplierInvoiceNo: input.supplierInvoiceNo,
        expectedAt: input.expectedAt ?? null,
        note: input.note,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'Purchase',
        entityId: String(purchase._id),
        summary: `Purchase order ${purchaseOrderNumber} created for ${supplier.name}`,
        after: { purchaseOrderNumber, supplierId: input.supplierId },
      },
      session,
    );

    return {
      purchaseId: String(purchase._id),
      purchaseOrderNumber,
      totalP: subtotalP,
      status: 'DRAFT',
    };
  });
}

export const ReceivePurchaseInput = z.object({
  purchaseId: z.string().min(1),
  /** Quantity received per product. Omit a product to receive nothing. */
  lines: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().min(0).max(100_000),
      }),
    )
    .min(1)
    .max(50),
  supplierInvoiceNo: z.string().max(64).optional(),
  /** An optional payment made at receipt time. */
  payment: z
    .object({
      method: z.enum(['CASH', 'BANK', 'MFS']),
      provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
      amountP: z.number().int().positive(),
      cashAccountId: z.string().min(1),
      referenceNo: z.string().max(64).optional(),
    })
    .optional(),
});

export type ReceivePurchaseInput = z.infer<typeof ReceivePurchaseInput>;

export interface ReceivedPurchase {
  purchaseId: string;
  purchaseOrderNumber: string;
  status: 'PARTIAL' | 'RECEIVED';
  receivedTotalP: number;
  paidP: number;
  dueP: number;
}

/**
 * Receive (part of) a purchase order.
 *
 * Only the quantity actually received is added to the stock, and the payable
 * grows by exactly the received value (plan §8.5, US-06). The weighted
 * average cost is recomputed by the stock primitive.
 */
export async function receivePurchase(
  context: AppContext,
  rawInput: unknown,
): Promise<ReceivedPurchase> {
  await connectToDatabase();

  const parsed = ReceivePurchaseInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The receipt details are not valid.',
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

    if (purchase.status === 'RECEIVED') {
      throw AppError.conflict(
        'This purchase order has already been fully received.',
      );
    }

    const lineByProduct = new Map(
      purchase.items.map((item) => [String(item.productId), item]),
    );

    // --- Work out what is being received ----------------------------------
    const receivedLines = input.lines
      .map((line) => {
        const item = lineByProduct.get(line.productId);

        if (!item) {
          throw AppError.validation(
            'A received product is not part of this purchase order.',
          );
        }

        const quantity = normalizeQuantity(line.quantity);

        if (quantity <= 0) return null;

        const alreadyReceived = normalizeQuantity(item.quantityReceived);
        const remaining = normalizeQuantity(
          item.quantityOrdered - alreadyReceived,
        );

        if (quantity > remaining) {
          throw AppError.validation(
            `Cannot receive ${quantity} — only ${remaining} remain on the order.`,
          );
        }

        return { item, quantity, alreadyReceived };
      })
      .filter((line): line is NonNullable<typeof line> => line !== null);

    if (receivedLines.length === 0) {
      throw AppError.validation('Enter a quantity to receive.');
    }

    // --- Stock IN and WAC update -------------------------------------------
    // Ordered by productId so concurrent receipts touch the rows in the same
    // order and cannot deadlock.
    const ordered = [...receivedLines].sort((a, b) =>
      a.item.productId.toString().localeCompare(b.item.productId.toString()),
    );

    let receivedTotalP = 0;

    for (const line of ordered) {
      const lineValueP = roundHalfUp(line.quantity * line.item.unitCostP);
      receivedTotalP += lineValueP;

      await applyStockChange(
        context,
        {
          branchId: String(purchase.branchId),
          productId: line.item.productId.toString(),
          quantityDelta: line.quantity,
          unitCostP: line.item.unitCostP,
          type: 'PURCHASE_IN',
          referenceType: 'PURCHASE',
          referenceId: String(purchase._id),
          note: line.item.name,
        },
        session,
      );
    }

    // --- Update the cumulative received quantities -------------------------
    const itemUpdates = ordered.map((line) => ({
      productId: line.item.productId.toString(),
      quantityReceived: normalizeQuantity(
        line.alreadyReceived + line.quantity,
      ),
    }));

    // The payable reflects the value actually received — not the value
    // ordered. Computing it from the cumulative received quantities keeps a
    // second receipt from double-counting the first.
    const totalReceivedValueP = purchase.items.reduce((sum, item) => {
      const update = itemUpdates.find(
        (entry) => entry.productId === String(item.productId),
      );
      const received = update
        ? update.quantityReceived
        : normalizeQuantity(item.quantityReceived);
      return sum + roundHalfUp(received * item.unitCostP);
    }, 0);

    // --- The received value becomes a payable ------------------------------
    const previousPaidP = purchase.paidP;

    await appendSupplierLedger(
      context,
      {
        supplierId: String(purchase.supplierId),
        branchId: String(purchase.branchId),
        type: 'PURCHASE_CREDIT',
        direction: 'CREDIT',
        amountP: receivedTotalP,
        referenceType: 'PURCHASE',
        referenceId: String(purchase._id),
        note: purchase.purchaseOrderNumber,
      },
      session,
    );

    // --- An optional payment at receipt time ------------------------------
    let paidP = previousPaidP;

    if (input.payment) {
      const accounts = await getCashAccountsForSale(
        context,
        [input.payment.cashAccountId],
        session,
      );

      if (accounts.length !== 1) {
        throw AppError.validation('The payment account is unavailable.');
      }

      await insertPayment(
        context,
        {
          branchId: String(purchase.branchId),
          direction: 'OUT',
          method: input.payment.method,
          provider: input.payment.provider,
          amountP: input.payment.amountP,
          cashAccountId: input.payment.cashAccountId,
          entityType: 'SUPPLIER',
          entityId: String(purchase.supplierId),
          referenceType: 'PURCHASE',
          referenceId: String(purchase._id),
          referenceNo: input.payment.referenceNo,
        },
        session,
      );

      // Money leaving the business reduces the cash account (plan R4).
      await adjustCashAccount(
        context,
        input.payment.cashAccountId,
        -input.payment.amountP,
        session,
      );

      await appendSupplierLedger(
        context,
        {
          supplierId: String(purchase.supplierId),
          branchId: String(purchase.branchId),
          type: 'PURCHASE_PAYMENT',
          direction: 'DEBIT',
          amountP: input.payment.amountP,
          referenceType: 'PURCHASE',
          referenceId: String(purchase._id),
          note: purchase.purchaseOrderNumber,
        },
        session,
      );

      paidP += input.payment.amountP;
    }

    // --- Work out the new status and totals --------------------------------
    const fullyReceived = purchase.items.every((item) => {
      const update = itemUpdates.find(
        (entry) => entry.productId === String(item.productId),
      );
      const received = update
        ? update.quantityReceived
        : normalizeQuantity(item.quantityReceived);

      return received >= normalizeQuantity(item.quantityOrdered);
    });

    const status = fullyReceived ? 'RECEIVED' : 'PARTIAL';

    // The payable is the total received value minus what has been paid.
    const dueP = Math.max(0, totalReceivedValueP - paidP);

    await updatePurchaseState(
      context,
      String(purchase._id),
      {
        status,
        items: itemUpdates,
        totals: {
          subtotalP: totalReceivedValueP,
          discountP: purchase.totals.discountP,
          taxP: purchase.totals.taxP,
          totalP: totalReceivedValueP,
        },
        paidP,
        dueP,
        receivedAt: new Date(),
        supplierInvoiceNo:
          input.supplierInvoiceNo ?? purchase.supplierInvoiceNo,
      },
      session,
    );

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'Purchase',
        entityId: String(purchase._id),
        summary: `Received ${purchase.purchaseOrderNumber} — ${receivedTotalP} poisha of stock`,
        after: {
          status,
          receivedTotalP,
          paidP,
          dueP,
        },
      },
      session,
    );

    return {
      purchaseId: String(purchase._id),
      purchaseOrderNumber: purchase.purchaseOrderNumber,
      status,
      receivedTotalP,
      paidP,
      dueP,
    };
  });
}

/** The purchase orders of the business. */
export async function listPurchaseOrders(
  context: AppContext,
  filter: PurchaseListFilter = {},
): ReturnType<typeof listPurchases> {
  return listPurchases(context, filter);
}

/** A single purchase order. */
export async function getPurchaseOrder(
  context: AppContext,
  purchaseId: string,
): ReturnType<typeof findPurchase> {
  return findPurchase(context, purchaseId);
}

/** Load a supplier inside the transaction, for the purchase flows. */
async function findSupplierForPurchase(
  context: AppContext,
  supplierId: string,
  session: Parameters<typeof findPurchase>[2],
) {
  const { findSupplier } = await import('@/db/repositories/supplier.repository');
  return findSupplier(context, supplierId, session);
}
