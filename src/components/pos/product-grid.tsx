'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/shared/display';
import { MoneyText } from '@/components/shared/display';
import { formatQuantity } from '@/modules/common/quantity';
import type { CartProduct } from '@/modules/pos/cart';
import type { Locale } from '@/types/domain';

/**
 * POS product grid (plan §5.2).
 *
 * Large touch targets (44px minimum) and high-contrast labels — the POS is
 * used on a shop counter, often by someone in a hurry.
 */

export interface ProductGridProps {
  products: CartProduct[];
  locale: Locale;
  searchLabel: string;
  emptyLabel: string;
  addLabel: string;
  outOfStockLabel: string;
  onAdd: (product: CartProduct) => void;
}

export function ProductGrid({
  products,
  locale,
  searchLabel,
  emptyLabel,
  addLabel,
  outOfStockLabel,
  onAdd,
}: ProductGridProps) {
  if (products.length === 0) {
    return <EmptyState title={emptyLabel} description={searchLabel} />;
  }

  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
      {products.map((product) => {
        const soldOut = product.trackStock && product.stockQuantity <= 0;

        return (
          <li key={product.productId}>
            <button
              type="button"
              disabled={soldOut}
              onClick={() => onAdd(product)}
              className="flex h-full min-h-[88px] w-full flex-col justify-between gap-2 rounded-[var(--radius)] border border-border bg-surface p-3 text-left transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="line-clamp-2 text-sm font-medium leading-snug">
                {product.name}
              </span>

              <span className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-sm font-semibold text-primary tnum">
                  <MoneyText poisha={product.unitPriceP} locale={locale} />
                </span>
                {soldOut ? (
                  <Badge variant="destructive">{outOfStockLabel}</Badge>
                ) : product.trackStock ? (
                  <Badge variant={product.stockQuantity <= 5 ? 'warning' : 'default'}>
                    {formatQuantity(product.stockQuantity, locale)}
                  </Badge>
                ) : null}
              </span>

              <span className="sr-only">{addLabel}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
