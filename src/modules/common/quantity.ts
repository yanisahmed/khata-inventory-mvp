/**
 * Quantity helpers (plan §11.1, A4).
 *
 * Stock quantities are stored as numbers with at most 3 decimal places so that
 * fractions of a kilogram stay representable. Quantities are NOT money, so
 * floating point is acceptable here — but every write is rounded through
 * `round3` to stop drift accumulating.
 */

export const QUANTITY_PRECISION = 3;

const QUANTITY_SCALE = 10 ** QUANTITY_PRECISION;

/** Round to 3 decimal places, half away from zero. */
export function round3(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`round3 received a non-finite value: ${value}`);
  }
  const scaled = value * QUANTITY_SCALE;
  const rounded = scaled < 0 ? -Math.round(-scaled) : Math.round(scaled);
  // Re-round to strip floating point residue (e.g. 0.1 + 0.2).
  return rounded / QUANTITY_SCALE;
}

/** Normalise a quantity for storage: rounded to 3 dp, -0 collapsed to 0. */
export function normalizeQuantity(value: number): number {
  const rounded = round3(value);
  return rounded === 0 ? 0 : rounded;
}

/** Sum quantities, normalising the result. */
export function sumQuantities(values: number[]): number {
  return normalizeQuantity(values.reduce((total, value) => total + value, 0));
}

/** Parse user-entered quantity text ("2", "1.5", "2.250"). */
export function parseQuantityInput(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('parseQuantityInput received a non-finite value');
    }
    return normalizeQuantity(input);
  }

  const cleaned = input.trim();
  if (cleaned === '') {
    throw new Error('parseQuantityInput received an empty value');
  }
  if (!/^-?\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new Error(`parseQuantityInput received an invalid quantity: ${input}`);
  }
  return normalizeQuantity(Number(cleaned));
}

/** True when two quantities are equal within the 3-dp storage precision. */
export function quantityEquals(a: number, b: number): boolean {
  return round3(a) === round3(b);
}

/**
 * True when a quantity is effectively zero at storage precision.
 *
 * Guards against `-0.0001` style residue being treated as a real quantity.
 */
export function isZeroQuantity(value: number): boolean {
  return normalizeQuantity(value) === 0;
}

/** Format a quantity for display, trimming trailing zeros. */
export function formatQuantity(value: number, locale: 'bn' | 'en' = 'bn'): string {
  const normalized = normalizeQuantity(value);
  const tag = locale === 'bn' ? 'bn-BD' : 'en-BD';
  return new Intl.NumberFormat(tag, {
    minimumFractionDigits: 0,
    maximumFractionDigits: QUANTITY_PRECISION,
  }).format(normalized);
}
