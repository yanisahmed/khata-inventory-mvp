import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx, isDuplicateKeyError } from '@/db/transaction';
import {
  adjustCashAccount,
  assertFound,
  findSaleByIdempotencyKey,
  getBusinessSettings,
  getCashAccountsForSale,
  getCustomerForSale,
  getProductsForSale,
  insertPayment,
  insertSale,
  nextInvoiceNumber,
} from '@/db/repositories/sale.repository';
import { AppError } from '@/modules/common/errors';
import { computeSaleTotals, computeDueAmount } from '@/modules/sales/totals';
import { applyStockChange, getUnitCostP } from '@/modules/inventory/ledger';
import { appendCustomerLedger } from '@/modules/customers/ledger';
import { recordAudit } from '@/modules/audit/service';
import type { AppContext, PaymentMode } from '@/types/domain';

/**
 * Sale creation (plan §8.2, §8.3).
 *
 * The whole checkout runs inside one transaction:
 *   stock decrement → sale insert → payments → customer ledger → movements
 *   → cash balances → audit log
 *
 * If any step fails, the entire transaction aborts and no partial sale, stock
 * change or ledger row survives (US-14).
 */

export const CreateSaleInput = z.object({
  branchId: z.string().min(1),
  customerId: z.string().min(1).nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().positive().max(100_000),
        unitPriceP: z.number().int().nonnegative(),
        discountP: z.number().int().nonnegative().default(0),
      }),
    )
    .min(1)
    .max(50),
  billDiscountP: z.number().int().nonnegative().default(0),
  taxRateBps: z.number().int().min(0).max(10_000).default(0),
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'BANK', 'MFS']),
        provider: z.enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER']).optional(),
        amountP: z.number().int().positive(),
        cashAccountId: z.string().min(1),
        referenceNo: z.string().max(64).optional(),
      }),
    )
    .min(1),
  note: z.string().max(500).optional(),
});

export type CreateSaleInput = z.infer<typeof CreateSaleInput>;

export interface CreatedSale {
  saleId: string;
  invoiceNumber: string;
  totalP: number;
  paidP: number;
  dueP: number;
  replayed: boolean;
  receiptUrl: string;
}

/**
 * Create a sale.
 *
 * `idempotencyKey` makes a retried checkout safe: replaying the same key
 * returns the original sale without touching stock a second time (US-14).
 */
export async function createSale(
  context: AppContext,
  rawInput: unknown,
  idempotencyKey: string,
): Promise<CreatedSale> {
  await connectToDatabase();

  const parsed = CreateSaleInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The sale details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  // --- Idempotency check before doing any work --------------------------
  const existing = await findSaleByIdempotencyKey(context, idempotencyKey);

  if (existing) {
    return toCreatedSale(existing, true);
  }

  try {
    return await withTx(async (session) => {
      // --- Load the business settings (tax rate, credit-limit mode) ------
      const business = await getBusinessSettings(context, session);

      assertFound(business, 'Business not found.');

      const taxRateBps = business.taxRateBps;

      // --- Load the products ----------------------------------------------
      const productIds = [...new Set(input.items.map((item) => item.productId))];
      const products = await getProductsForSale(context, productIds, session);

      if (products.length !== productIds.length) {
        throw AppError.validation('One or more products are unavailable.');
      }

      const productById = new Map(
        products.map((product) => [String(product._id), product]),
      );

      // --- Credit sale validation ----------------------------------------
      const customerId = input.customerId ?? null;
      const customer = customerId
        ? await getCustomerForSale(context, customerId, session)
        : null;

      if (customerId && !customer) {
        throw AppError.notFound('Customer not found.');
      }

      // --- Compute the cost snapshot for each line ------------------------
      const lineInputs = [];
      for (const item of input.items) {
        const product = productById.get(item.productId)!;
        const unitCostP = await getUnitCostP(
          context,
          input.branchId,
          item.productId,
          session,
        );

        lineInputs.push({
          productId: item.productId,
          quantity: item.quantity,
          unitPriceP: item.unitPriceP,
          discountP: item.discountP,
          taxRateBps: product.taxRateBps ?? taxRateBps,
          unitCostP,
        });
      }

      const computed = computeSaleTotals(lineInputs, input.billDiscountP);
      const totalP = computed.totals.totalP;

      const paidP = input.payments.reduce(
        (sum, payment) => sum + payment.amountP,
        0,
      );
      const dueP = computeDueAmount(totalP, paidP);

      if (dueP > 0 && !customerId) {
        throw AppError.validation(
          'A customer is required for a credit sale.',
          { customerId: ['Select a customer for a credit sale.'] },
        );
      }

      // --- Credit limit check (warn by default, U2) ----------------------
      if (
        customer &&
        customer.creditLimitP !== null &&
        dueP > 0 &&
        business.creditLimitEnabled === false
      ) {
        const projected = customer.balanceP + dueP;
        if (projected > customer.creditLimitP) {
          throw AppError.forbidden(
            'This sale exceeds the customer credit limit.',
          );
        }
      }

      // --- Validate the cash accounts -------------------------------------
      const accountIds = [
        ...new Set(input.payments.map((payment) => payment.cashAccountId)),
      ];
      const accounts = await getCashAccountsForSale(
        context,
        accountIds,
        session,
      );

      if (accounts.length !== accountIds.length) {
        throw AppError.validation(
          'One or more payment accounts are unavailable.',
        );
      }

      // --- Decrement stock (conditional, ordered by _id to avoid deadlock) -
      const orderedLines = [...computed.lines].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );

      for (const line of orderedLines) {
        const product = productById.get(line.productId)!;
        await applyStockChange(
          context,
          {
            branchId: input.branchId,
            productId: line.productId,
            quantityDelta: -line.quantity,
            unitCostP: line.unitCostP,
            type: 'SALE_OUT',
            referenceType: 'SALE',
            note: product.name,
          },
          session,
        );
      }

      // --- Insert the sale ------------------------------------------------
      const invoiceNumber = await nextInvoiceNumber(context, session);
      const paymentMode: PaymentMode =
        dueP > 0 ? (paidP > 0 ? 'SPLIT' : 'CREDIT') : 'CASH';

      const sale = await insertSale(
        context,
        {
          branchId: input.branchId,
          invoiceNumber,
          status: dueP > 0 ? 'PARTIALLY_PAID' : 'COMPLETED',
          paymentMode,
          customerId: customer ? String(customer._id) : null,
          customerNameSnapshot: customer?.name,
          cashierId: context.userId,
          items: computed.lines.map((line) => {
            const product = productById.get(line.productId)!;
            return {
              productId: line.productId,
              name: product.name,
              sku: product.sku,
              barcode: product.barcode,
              quantity: line.quantity,
              unit: product.unit,
              unitPriceP: line.unitPriceP,
              discountP: line.discountP,
              taxRateBps: line.taxRateBps,
              taxP: line.taxP,
              lineTotalP: line.lineTotalP,
              unitCostP: line.unitCostP,
              cogsP: line.cogsP,
            };
          }),
          totals: computed.totals,
          paidP,
          dueP,
          dueDate: dueP > 0 ? (input.dueDate ?? null) : null,
          taxInclusive: business.taxInclusive,
          costTotalP: computed.costTotalP,
          idempotencyKey,
          note: input.note,
          receiptNo: invoiceNumber,
        },
        session,
      );

      // --- Record the payments --------------------------------------------
      for (const payment of input.payments) {
        await insertPayment(
          context,
          {
            branchId: input.branchId,
            direction: 'IN',
            method: payment.method,
            provider: payment.provider,
            amountP: payment.amountP,
            cashAccountId: payment.cashAccountId,
            entityType: customerId ? 'CUSTOMER' : 'OTHER',
            entityId: customerId ?? undefined,
            referenceType: 'SALE',
            referenceId: String(sale._id),
            referenceNo: payment.referenceNo,
          },
          session,
        );

        // Only the money actually received reaches the cash account.
        await adjustCashAccount(context, payment.cashAccountId, payment.amountP, session);
      }

      // --- The credit portion becomes a receivable ------------------------
      if (dueP > 0 && customer) {
        await appendCustomerLedger(
          context,
          {
            customerId: String(customer._id),
            branchId: input.branchId,
            type: 'SALE_CREDIT',
            direction: 'DEBIT',
            amountP: dueP,
            referenceType: 'SALE',
            referenceId: String(sale._id),
            dueDate: input.dueDate ?? null,
            note: invoiceNumber,
          },
          session,
        );
      }

      // --- Audit ------------------------------------------------------------
      await recordAudit(
        context,
        {
          action: 'CREATE',
          entityType: 'Sale',
          entityId: String(sale._id),
          summary: `Sale ${invoiceNumber} — total ${totalP} poisha, due ${dueP} poisha`,
          after: {
            invoiceNumber,
            totalP,
            paidP,
            dueP,
            itemCount: computed.lines.length,
          },
        },
        session,
      );

      return {
        saleId: String(sale._id),
        invoiceNumber,
        totalP,
        paidP,
        dueP,
        replayed: false,
        receiptUrl: `/pos/receipt/${sale._id}`,
      };
    });
  } catch (error) {
    // A duplicate key means another request with the same idempotency key
    // won the race — return that sale instead of failing the retry.
    if (isDuplicateKeyError(error)) {
      const replay = await findSaleByIdempotencyKey(context, idempotencyKey);

      if (replay) {
        return toCreatedSale(replay, true);
      }
    }

    throw error;
  }
}

/** Shape a stored sale into the result the caller expects. */
function toCreatedSale(
  sale: {
    _id: unknown;
    invoiceNumber: string;
    totals: { totalP: number };
    paidP: number;
    dueP: number;
  },
  replayed: boolean,
): CreatedSale {
  return {
    saleId: String(sale._id),
    invoiceNumber: sale.invoiceNumber,
    totalP: sale.totals.totalP,
    paidP: sale.paidP,
    dueP: sale.dueP,
    replayed,
    receiptUrl: `/pos/receipt/${sale._id}`,
  };
}
