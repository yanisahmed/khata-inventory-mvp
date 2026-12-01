'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MoneyText } from '@/components/shared/display';
import { formatQuantity } from '@/modules/common/quantity';
import type { CartState, CartPreview } from '@/modules/pos/cart';
import type { Locale } from '@/types/domain';

/**
 * POS cart panel (plan §5.2, US-01).
 *
 * The panel shows the live totals computed with the server's documented
 * discount/tax order, so the cashier sees the same numbers the receipt will
 * print.
 */

export interface CartPanelProps {
  cart: CartState;
  preview: CartPreview;
  locale: Locale;
  labels: {
    cart: string;
    empty: string;
    emptyHint: string;
    remove: string;
    clear: string;
    subtotal: string;
    discount: string;
    tax: string;
    total: string;
    charge: string;
    billDiscount: string;
    outOfStock: string;
  };
  submitting: boolean;
  onQuantityChange: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onClear: () => void;
  onBillDiscountChange: (discountP: number) => void;
  onCharge: () => void;
}

export function CartPanel({
  cart,
  preview,
  locale,
  labels,
  submitting,
  onQuantityChange,
  onRemove,
  onClear,
  onBillDiscountChange,
  onCharge,
}: CartPanelProps) {
  const canCharge = cart.lines.length > 0 && !submitting;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
          {labels.cart}
        </h2>
        {cart.lines.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={onClear}>
            {labels.clear}
          </Button>
        ) : null}
      </div>

      {cart.lines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-border-strong px-4 py-10 text-center">
          <p className="text-sm font-medium">{labels.empty}</p>
          <p className="text-xs text-muted">{labels.emptyHint}</p>
        </div>
      ) : (
        <ul className="flex-1 space-y-2 overflow-y-auto">
          {cart.lines.map((line) => {
            const linePreview = preview.lines.find(
              (entry) => entry.productId === line.productId,
            );
            const short = line.trackStock && line.quantity > line.stockQuantity;

            return (
              <li
                key={line.productId}
                className="rounded-[var(--radius)] border border-border bg-surface p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm font-medium leading-snug">
                    {line.name}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onRemove(line.productId)}
                    aria-label={`${labels.remove}: ${line.name}`}
                    className="h-8 shrink-0 px-2 text-xs"
                  >
                    ✕
                  </Button>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-9 w-9"
                      onClick={() =>
                        onQuantityChange(line.productId, line.quantity - 1)
                      }
                      aria-label={`${labels.remove}: ${line.name}`}
                    >
                      −
                    </Button>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={line.quantity}
                      onChange={(event) =>
                        onQuantityChange(
                          line.productId,
                          Number.parseFloat(event.target.value) || 0,
                        )
                      }
                      aria-label={line.name}
                      className="h-9 w-20 rounded-[var(--radius)] border border-border bg-surface px-2 text-center text-sm tnum"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-9 w-9"
                      onClick={() =>
                        onQuantityChange(line.productId, line.quantity + 1)
                      }
                      aria-label={`${labels.cart}: ${line.name}`}
                    >
                      +
                    </Button>
                  </div>

                  <span className="text-sm font-semibold tnum">
                    <MoneyText
                      poisha={linePreview?.lineTotalP ?? 0}
                      locale={locale}
                    />
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                  <span className="tnum">
                    {formatQuantity(line.quantity, locale)} ×{' '}
                    <MoneyText poisha={line.unitPriceP} locale={locale} />
                  </span>
                  {short ? (
                    <Badge variant="destructive">{labels.outOfStock}</Badge>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2 text-sm">
          <label htmlFor="pos-bill-discount" className="text-muted">
            {labels.billDiscount}
          </label>
          <input
            id="pos-bill-discount"
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={(cart.billDiscountP / 100).toFixed(2)}
            onChange={(event) =>
              onBillDiscountChange(
                Math.round((Number.parseFloat(event.target.value) || 0) * 100),
              )
            }
            className="h-9 w-28 rounded-[var(--radius)] border border-border bg-surface px-2 text-right text-sm tnum"
          />
        </div>

        <dl className="space-y-1 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-muted">{labels.subtotal}</dt>
            <dd className="tnum">
              <MoneyText poisha={preview.subtotalP} locale={locale} />
            </dd>
          </div>
          {preview.discountP > 0 ? (
            <div className="flex items-center justify-between">
              <dt className="text-muted">{labels.discount}</dt>
              <dd className="tnum text-success">
                −<MoneyText poisha={preview.discountP} locale={locale} />
              </dd>
            </div>
          ) : null}
          {preview.taxP > 0 ? (
            <div className="flex items-center justify-between">
              <dt className="text-muted">{labels.tax}</dt>
              <dd className="tnum">
                <MoneyText poisha={preview.taxP} locale={locale} />
              </dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-border pt-1.5 text-base font-semibold">
            <dt>{labels.total}</dt>
            <dd className="tnum text-primary">
              <MoneyText poisha={preview.totalP} locale={locale} />
            </dd>
          </div>
        </dl>

        <Button
          size="lg"
          className="w-full"
          disabled={!canCharge}
          onClick={onCharge}
        >
          {labels.charge}
        </Button>
      </div>
    </div>
  );
}
