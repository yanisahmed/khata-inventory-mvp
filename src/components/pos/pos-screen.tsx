'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input, Select } from '@/components/ui/form';
import { ProductGrid } from '@/components/pos/product-grid';
import { CartPanel } from '@/components/pos/cart-panel';
import {
  PaymentDialog,
  type PaymentDraft,
} from '@/components/pos/payment-dialog';
import {
  addToCart,
  clearCart,
  emptyCart,
  findByBarcode,
  previewCart,
  removeLine,
  setBillDiscount,
  setLineQuantity,
  type CartState,
} from '@/modules/pos/cart';
import type { PosCatalogue } from '@/modules/pos/catalogue';
import type { Locale } from '@/types/domain';

/**
 * POS screen (plan §5.2, US-01, US-14).
 *
 * The cart lives in client state; the server recomputes the totals and
 * re-checks stock, taxes and permissions on submit. The idempotency key is
 * generated once per cart attempt and reused for retries, so a double-submit
 * returns the original sale instead of creating a second one.
 */

export interface PosScreenProps {
  catalogue: PosCatalogue;
  branchId: string;
  locale: Locale;
  labels: {
    search: string;
    cart: string;
    cartEmpty: string;
    cartEmptyHint: string;
    addToCart: string;
    removeItem: string;
    clearCart: string;
    billDiscount: string;
    taxRate: string;
    charge: string;
    paymentMethod: string;
    splitPayment: string;
    addPayment: string;
    cash: string;
    bank: string;
    mfs: string;
    referenceNo: string;
    creditSale: string;
    selectCustomer: string;
    dueDate: string;
    downPayment: string;
    amountDue: string;
    creditLimitWarning: string;
    saleComplete: string;
    printReceipt: string;
    newSale: string;
    outOfStock: string;
    subtotal: string;
    discount: string;
    tax: string;
    total: string;
    allCategories: string;
    cancel: string;
    confirm: string;
    balanceToPay: string;
    overpaid: string;
    noProducts: string;
    receiptNumber: string;
  };
  createSale: (
    input: unknown,
    idempotencyKey: string,
  ) => Promise<
    | { ok: true; data: { receiptUrl: string; invoiceNumber: string } }
    | { ok: false; error: { code: string; message: string } }
  >;
}

export function PosScreen({
  catalogue,
  branchId,
  locale,
  labels,
  createSale,
}: PosScreenProps) {
  const router = useRouter();

  const [cart, setCart] = React.useState<CartState>(emptyCart);
  const [search, setSearch] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [paymentOpen, setPaymentOpen] = React.useState(false);
  /** Increments on every open so the payment dialog remounts fresh. */
  const [paymentOpenKey, setPaymentOpenKey] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [completed, setCompleted] = React.useState<{
    receiptUrl: string;
    invoiceNumber: string;
  } | null>(null);

  /**
   * The idempotency key for the current cart attempt.
   *
   * It is regenerated after a successful sale and reused on retries of the
   * same cart, so a double-click cannot create two sales (US-14).
   */
  const [idempotencyKey, setIdempotencyKey] = React.useState(createKey);

  const preview = React.useMemo(() => previewCart(cart), [cart]);

  const visibleProducts = React.useMemo(() => {
    const term = search.trim().toLowerCase();

    return catalogue.products.filter((product) => {
      if (categoryId && product.categoryId !== categoryId) return false;
      if (term === '') return true;
      return (
        product.name.toLowerCase().includes(term) ||
        (product.sku ?? '').toLowerCase().includes(term) ||
        (product.barcode ?? '').includes(term)
      );
    });
  }, [catalogue.products, search, categoryId]);

  function handleSearchChange(value: string) {
    setSearch(value);

    // A keyboard-wedge scanner types the barcode and presses Enter. When the
    // typed value matches a barcode exactly, add it straight to the cart.
    const matched = findByBarcode(catalogue.products, value);
    if (matched) {
      setCart((current) => addToCart(current, matched));
      setSearch('');
    }
  }

  function handleAdd(product: PosCatalogue['products'][number]) {
    setCart((current) => addToCart(current, product));
  }

  function handleCharge() {
    setError(null);
    setPaymentOpenKey((key) => key + 1);
    setPaymentOpen(true);
  }

  async function handleConfirmPayment(input: {
    payments: PaymentDraft[];
    customerId: string | null;
    dueDate: string | null;
  }) {
    setSubmitting(true);
    setError(null);

    try {
      const result = await createSale(
        {
          branchId,
          customerId: input.customerId,
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          items: cart.lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            unitPriceP: line.unitPriceP,
            discountP: line.discountP,
          })),
          billDiscountP: cart.billDiscountP,
          taxRateBps: catalogue.taxRateBps,
          payments: input.payments.map((payment) => ({
            method: payment.method,
            provider: payment.provider,
            amountP: payment.amountP,
            cashAccountId: payment.cashAccountId,
            referenceNo: payment.referenceNo,
          })),
        },
        idempotencyKey,
      );

      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      setCompleted({
        receiptUrl: result.data.receiptUrl,
        invoiceNumber: result.data.invoiceNumber,
      });
      setPaymentOpen(false);
      setCart(emptyCart);
      // A new cart attempt needs a new key (US-14 AC-3).
      setIdempotencyKey(createKey());
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'The sale could not be saved.',
      );
    } finally {
      setSubmitting(false);
    }
  }


  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-3">
      {completed ? (
        <Alert variant="success">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>
              {labels.saleComplete} · {completed.invoiceNumber}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(completed.receiptUrl)}
            >
              {labels.printReceipt}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCompleted(null)}
            >
              {labels.newSale}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={search}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder={labels.search}
              aria-label={labels.search}
              className="h-12 text-base"
              autoFocus
            />
            <Select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              aria-label={labels.allCategories}
              className="h-12 sm:w-56"
            >
              <option value="">{labels.allCategories}</option>
              {catalogue.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </div>

          <ProductGrid
            products={visibleProducts}
            locale={locale}
            searchLabel={labels.search}
            emptyLabel={labels.noProducts}
            addLabel={labels.addToCart}
            outOfStockLabel={labels.outOfStock}
            onAdd={handleAdd}
          />
        </section>

        <aside className="lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)]">
          <div className="flex h-full flex-col rounded-[var(--radius)] border border-border bg-surface p-3">
            <CartPanel
              cart={cart}
              preview={preview}
              locale={locale}
              labels={{
                cart: labels.cart,
                empty: labels.cartEmpty,
                emptyHint: labels.cartEmptyHint,
                remove: labels.removeItem,
                clear: labels.clearCart,
                subtotal: labels.subtotal,
                discount: labels.discount,
                tax: labels.tax,
                total: labels.total,
                charge: labels.charge,
                billDiscount: labels.billDiscount,
                outOfStock: labels.outOfStock,
              }}
              submitting={submitting}
              onQuantityChange={(productId, quantity) =>
                setCart((current) => setLineQuantity(current, productId, quantity))
              }
              onRemove={(productId) =>
                setCart((current) => removeLine(current, productId))
              }
              onClear={() => setCart(clearCart())}
              onBillDiscountChange={(discountP) =>
                setCart((current) => setBillDiscount(current, discountP))
              }
              onCharge={handleCharge}
            />
          </div>
        </aside>
      </div>

      <PaymentDialog
        // The key makes the dialog remount fresh for each attempt, so a
        // previous payment never leaks into the next sale.
        key={paymentOpen ? `payment-${paymentOpenKey}` : 'payment-closed'}
        open={paymentOpen}
        totalP={preview.totalP}
        accounts={catalogue.cashAccounts}
        customers={catalogue.customers}
        locale={locale}
        creditLimitEnabled={catalogue.creditLimitEnabled}
        labels={{
          title: labels.paymentMethod,
          method: labels.paymentMethod,
          account: labels.paymentMethod,
          amount: labels.downPayment,
          reference: labels.referenceNo,
          addPayment: labels.addPayment,
          creditSale: labels.creditSale,
          selectCustomer: labels.selectCustomer,
          dueDate: labels.dueDate,
          downPayment: labels.downPayment,
          amountDue: labels.amountDue,
          confirm: labels.charge,
          cancel: labels.cancel,
          cash: labels.cash,
          bank: labels.bank,
          mfs: labels.mfs,
          creditLimitWarning: labels.creditLimitWarning,
          splitPayment: labels.splitPayment,
          balanceToPay: labels.balanceToPay,
          overpaid: labels.overpaid,
          total: labels.total,
        }}
        onConfirm={handleConfirmPayment}
        onClose={() => setPaymentOpen(false)}
      />
    </div>
  );
}

/** A fresh idempotency key for a cart attempt (plan §14.2). */
function createKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
