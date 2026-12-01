import { describe, expect, it } from 'vitest';
import {
  addToCart,
  clearCart,
  emptyCart,
  findByBarcode,
  overstockLines,
  previewCart,
  removeLine,
  setBillDiscount,
  setLineDiscount,
  setLineQuantity,
  type CartProduct,
} from '@/modules/pos/cart';

/**
 * POS cart behaviour (plan §5.2, US-01).
 *
 * The cart mirrors the server's documented discount/tax order so the cashier
 * sees the same number the receipt will print.
 */

function makeProduct(overrides: Partial<CartProduct> = {}): CartProduct {
  return {
    productId: 'product-1',
    name: 'চিনি ঝোলা',
    sku: 'SKU-1',
    barcode: '1000000000001',
    unit: 'KG',
    unitPriceP: 12_000, // ৳120.00 per kg
    taxRateBps: 0,
    stockQuantity: 10,
    trackStock: true,
    ...overrides,
  };
}

describe('addToCart', () => {
  it('adds a product as a new line', () => {
    const cart = addToCart(emptyCart, makeProduct(), 1);

    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({
      productId: 'product-1',
      quantity: 1,
      discountP: 0,
    });
  });

  it('merges a repeated product into one line and adds the quantities', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = addToCart(cart, makeProduct(), 2);

    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].quantity).toBe(3);
  });

  it('ignores a non-positive quantity', () => {
    const cart = addToCart(emptyCart, makeProduct(), 0);

    expect(cart.lines).toHaveLength(0);
  });

  it('keeps fractional quantities to 3 decimal places', () => {
    const cart = addToCart(emptyCart, makeProduct(), 1.5);

    expect(cart.lines[0].quantity).toBe(1.5);
  });
});

describe('setLineQuantity', () => {
  it('updates the quantity of a line', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = setLineQuantity(cart, 'product-1', 4);

    expect(cart.lines[0].quantity).toBe(4);
  });

  it('removes the line when the quantity reaches zero', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = setLineQuantity(cart, 'product-1', 0);

    expect(cart.lines).toHaveLength(0);
  });
});

describe('removeLine and clearCart', () => {
  it('removes only the requested line', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = addToCart(cart, makeProduct({ productId: 'product-2' }), 1);
    cart = removeLine(cart, 'product-1');

    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0].productId).toBe('product-2');
  });

  it('empties the cart and resets the bill discount', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = setBillDiscount(cart, 500);
    cart = clearCart();

    expect(cart.lines).toHaveLength(0);
    expect(cart.billDiscountP).toBe(0);
  });
});

describe('previewCart', () => {
  it('computes the line total from price and quantity', () => {
    const cart = addToCart(emptyCart, makeProduct({ unitPriceP: 10_000 }), 2);
    const preview = previewCart(cart);

    expect(preview.subtotalP).toBe(20_000);
    expect(preview.taxP).toBe(0);
    expect(preview.totalP).toBe(20_000);
  });

  it('applies the line discount before the tax base', () => {
    // ৳100 × 2 = ৳200, less a ৳30 line discount = ৳170, plus 10% tax = ৳187.
    const cart = addToCart(
      emptyCart,
      makeProduct({ unitPriceP: 10_000, taxRateBps: 1_000 }),
      2,
    );
    const withDiscount = setLineDiscount(cart, 'product-1', 3_000);
    const preview = previewCart(withDiscount);

    expect(preview.subtotalP).toBe(17_000);
    expect(preview.taxP).toBe(1_700);
    expect(preview.totalP).toBe(18_700);
  });

  it('spreads the bill discount across lines so the total still adds up', () => {
    let cart = addToCart(
      emptyCart,
      makeProduct({ productId: 'a', unitPriceP: 10_000 }),
      1,
    );
    cart = addToCart(
      cart,
      makeProduct({ productId: 'b', unitPriceP: 5_000 }),
      1,
    );
    cart = setBillDiscount(cart, 3_333);

    const preview = previewCart(cart);

    // The bill discount is allocated with a largest-remainder split, so the
    // per-line totals still reconcile to the bill total exactly.
    const lineSum = preview.lines.reduce(
      (sum, line) => sum + line.lineTotalP,
      0,
    );
    expect(lineSum).toBe(preview.totalP);
    expect(preview.totalP).toBe(10_000 + 5_000 - 3_333);
  });

  it('caps the bill discount at the subtotal', () => {
    let cart = addToCart(emptyCart, makeProduct({ unitPriceP: 1_000 }), 1);
    cart = setBillDiscount(cart, 99_999);

    const preview = previewCart(cart);

    expect(preview.totalP).toBe(0);
    expect(preview.discountP).toBe(1_000);
  });

  it('never lets the bill discount go negative', () => {
    let cart = addToCart(emptyCart, makeProduct(), 1);
    cart = setBillDiscount(cart, -500);

    expect(cart.billDiscountP).toBe(0);
  });
});

describe('overstockLines', () => {
  it('flags a line whose quantity exceeds the available stock', () => {
    const cart = addToCart(
      emptyCart,
      makeProduct({ stockQuantity: 2 }),
      3,
    );

    expect(overstockLines(cart)).toHaveLength(1);
  });

  it('does not flag products that do not track stock', () => {
    const cart = addToCart(
      emptyCart,
      makeProduct({ stockQuantity: 0, trackStock: false }),
      5,
    );

    expect(overstockLines(cart)).toHaveLength(0);
  });
});

describe('findByBarcode', () => {
  it('matches a product by its exact barcode', () => {
    const product = makeProduct();

    expect(findByBarcode([product], '1000000000001')).toBe(product);
  });

  it('returns undefined for an unknown or empty barcode', () => {
    const product = makeProduct();

    expect(findByBarcode([product], '9999999999999')).toBeUndefined();
    expect(findByBarcode([product], '  ')).toBeUndefined();
  });
});
