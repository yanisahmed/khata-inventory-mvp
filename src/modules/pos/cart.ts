import { normalizeQuantity } from '@/modules/common/quantity';
import { roundHalfUp } from '@/modules/common/money';

/**
 * POS cart state (plan §5.2, US-01).
 *
 * The cart is client-side state only — the server recomputes every total from
 * persisted product data and ignores whatever the client sends (plan §15.1).
 * This module therefore focuses on cart *behaviour*: line merging, quantity
 * clamping and a live total preview that mirrors the server's documented
 * discount/tax order.
 */

export interface CartProduct {
  productId: string;
  name: string;
  sku?: string;
  barcode?: string;
  /** The category the product belongs to, for the POS category filter. */
  categoryId?: string;
  unit: string;
  /** Selling price per unit in poisha. */
  unitPriceP: number;
  /** Tax rate in basis points for this line. */
  taxRateBps: number;
  /** On-hand quantity at the active branch. */
  stockQuantity: number;
  /** Products with `trackStock: false` are not limited by stock. */
  trackStock: boolean;
  imageUrl?: string;
}

export interface CartLine {
  productId: string;
  name: string;
  unit: string;
  unitPriceP: number;
  taxRateBps: number;
  quantity: number;
  /** Line-level discount in poisha, across the whole line. */
  discountP: number;
  stockQuantity: number;
  trackStock: boolean;
}

export interface CartState {
  lines: CartLine[];
  /** Bill-level discount in poisha. */
  billDiscountP: number;
}

export const emptyCart: CartState = { lines: [], billDiscountP: 0 };

/**
 * Add a product to the cart.
 *
 * Adding a product that is already in the cart increases its quantity rather
 * than creating a second line — this is what makes a barcode scan of the same
 * item twice behave like "2 × item".
 */
export function addToCart(
  cart: CartState,
  product: CartProduct,
  quantity = 1,
): CartState {
  const amount = normalizeQuantity(quantity);
  if (amount <= 0) return cart;

  const existingIndex = cart.lines.findIndex(
    (line) => line.productId === product.productId,
  );

  if (existingIndex === -1) {
    return {
      ...cart,
      lines: [
        ...cart.lines,
        {
          productId: product.productId,
          name: product.name,
          unit: product.unit,
          unitPriceP: product.unitPriceP,
          taxRateBps: product.taxRateBps,
          quantity: amount,
          discountP: 0,
          stockQuantity: product.stockQuantity,
          trackStock: product.trackStock,
        },
      ],
    };
  }

  const lines = [...cart.lines];
  const line = lines[existingIndex];
  const nextQuantity = normalizeQuantity(line.quantity + amount);

  lines[existingIndex] = {
    ...line,
    quantity: nextQuantity,
    // The stock figure is refreshed so the availability warning stays current.
    stockQuantity: product.stockQuantity,
    trackStock: product.trackStock,
  };

  return { ...cart, lines };
}

/** Set the quantity of a line. A quantity of zero or less removes the line. */
export function setLineQuantity(
  cart: CartState,
  productId: string,
  quantity: number,
): CartState {
  const amount = normalizeQuantity(quantity);

  if (amount <= 0) {
    return removeLine(cart, productId);
  }

  return {
    ...cart,
    lines: cart.lines.map((line) =>
      line.productId === productId ? { ...line, quantity: amount } : line,
    ),
  };
}

/** Set the line-level discount in poisha. Negative values are clamped to zero. */
export function setLineDiscount(
  cart: CartState,
  productId: string,
  discountP: number,
): CartState {
  const discount = Math.max(0, Math.round(discountP));

  return {
    ...cart,
    lines: cart.lines.map((line) =>
      line.productId === productId ? { ...line, discountP: discount } : line,
    ),
  };
}

/** Set the bill-level discount in poisha. Negative values are clamped to zero. */
export function setBillDiscount(cart: CartState, billDiscountP: number): CartState {
  return {
    ...cart,
    billDiscountP: Math.max(0, Math.round(billDiscountP)),
  };
}

/** Remove a single line from the cart. */
export function removeLine(cart: CartState, productId: string): CartState {
  return {
    ...cart,
    lines: cart.lines.filter((line) => line.productId !== productId),
  };
}

/** Empty the cart, keeping the bill discount reset to zero. */
export function clearCart(): CartState {
  return { lines: [], billDiscountP: 0 };
}

/**
 * The lines whose requested quantity exceeds the available stock.
 *
 * The server still enforces this — the cart only warns the cashier early.
 */
export function overstockLines(cart: CartState): CartLine[] {
  return cart.lines.filter(
    (line) => line.trackStock && line.quantity > line.stockQuantity,
  );
}

export interface CartPreviewLine {
  productId: string;
  quantity: number;
  /** Net of the line discount, before tax and the bill discount. */
  netP: number;
  taxP: number;
  /** The line's share of the bill discount. */
  allocatedDiscountP: number;
  lineTotalP: number;
}

export interface CartPreview {
  lines: CartPreviewLine[];
  subtotalP: number;
  taxP: number;
  discountP: number;
  totalP: number;
}

/**
 * Preview the cart totals using the server's documented order (plan §11.1).
 *
 * Line gross → line discount → line tax → subtotal → proportional bill
 * discount → total. The bill discount is distributed with the same
 * largest-remainder technique the server uses, so the preview matches the
 * stored totals to the poisha.
 */
export function previewCart(cart: CartState): CartPreview {
  const computed = cart.lines.map((line) => {
    const quantity = normalizeQuantity(line.quantity);
    const grossP = roundHalfUp(line.unitPriceP * quantity);
    const discountP = Math.min(line.discountP, grossP);
    const netP = grossP - discountP;
    const taxP = roundHalfUp((netP * line.taxRateBps) / 10_000);
    return { line, netP, taxP };
  });

  const subtotalP = computed.reduce((sum, entry) => sum + entry.netP, 0);
  const taxP = computed.reduce((sum, entry) => sum + entry.taxP, 0);

  const cappedBillDiscount = Math.min(
    Math.max(0, cart.billDiscountP),
    subtotalP,
  );

  const weights = computed.map((entry) => entry.netP);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);

  const allocated = weights.map((weight) =>
    weightSum === 0 ? 0 : roundHalfUp((cappedBillDiscount * weight) / weightSum),
  );
  const distributed = allocated.reduce((sum, part) => sum + part, 0);
  if (computed.length > 0) {
    allocated[0] += cappedBillDiscount - distributed;
  }

  const lines: CartPreviewLine[] = computed.map((entry, index) => {
    const allocatedDiscountP = allocated[index] ?? 0;
    return {
      productId: entry.line.productId,
      quantity: entry.line.quantity,
      netP: entry.netP,
      taxP: entry.taxP,
      allocatedDiscountP,
      lineTotalP: entry.netP - allocatedDiscountP + entry.taxP,
    };
  });

  const totalP = lines.reduce((sum, line) => sum + line.lineTotalP, 0);

  return {
    lines,
    subtotalP,
    taxP,
    discountP:
      cappedBillDiscount +
      computed.reduce((sum, entry) => sum + entry.line.discountP, 0),
    totalP,
  };
}

/**
 * Find a product by barcode in a catalogue.
 *
 * Barcode scanners act as keyboards, so the scanned value arrives as a typed
 * string; the exact match is what identifies the product (plan A6).
 */
export function findByBarcode(
  products: CartProduct[],
  barcode: string,
): CartProduct | undefined {
  const trimmed = barcode.trim();
  if (trimmed === '') return undefined;
  return products.find((product) => product.barcode === trimmed);
}
