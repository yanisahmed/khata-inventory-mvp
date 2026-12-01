/**
 * Money helpers (plan §11.1, D4).
 *
 * Money is an integer count of poisha: 1 BDT = 100 poisha. No float
 * arithmetic is permitted on money anywhere in this codebase — every function
 * here takes and returns integers.
 */

export const POISHA_PER_TAKA = 100;

/** Largest amount we accept, in poisha (BDT 9,000,000,000 — well inside 2^53). */
export const MAX_POISHA = 900_000_000_000;

/**
 * Round half away from zero to the nearest integer.
 *
 * `Math.round` rounds half *up* (toward +Infinity), which produces wrong
 * results for negative halves. Money deltas can legitimately be negative
 * (a refund), so we implement the symmetric rule explicitly.
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`roundHalfUp received a non-finite value: ${value}`);
  }
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Apply a basis-point rate to an integer poisha amount.
 *
 * `applyBps(1000, 500)` → 50 (5% of 1000 poisha).
 */
export function applyBps(amountP: number, bps: number): number {
  assertIntegerPoisha(amountP, 'amountP');
  assertInteger(bps, 'bps');
  return roundHalfUp((amountP * bps) / 10_000);
}

/**
 * Convert a taka amount (possibly fractional) to poisha.
 * Rejects more than 2 decimal places so no precision is silently lost.
 */
export function takaToPoisha(taka: number): number {
  if (!Number.isFinite(taka)) {
    throw new Error(`takaToPoisha received a non-finite value: ${taka}`);
  }
  const scaled = taka * POISHA_PER_TAKA;
  const rounded = roundHalfUp(scaled);
  // Guard against inputs like 10.005 that would round to a different cent.
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new Error(
      `takaToPoisha received more than 2 decimal places: ${taka}`,
    );
  }
  return rounded;
}

/** Convert poisha back to a taka number (for display only — never for math). */
export function poishaToTaka(poisha: number): number {
  assertIntegerPoisha(poisha, 'poisha');
  return poisha / POISHA_PER_TAKA;
}

/**
 * Parse user-entered money text into poisha.
 *
 * Accepts "1,250.50", "1250", "৳1,250.50" and rejects anything ambiguous.
 */
export function parseMoneyInput(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('parseMoneyInput received a non-finite value');
    }
    return takaToPoisha(input);
  }

  const cleaned = input.replace(/[৳,\s]/g, '').trim();
  if (cleaned === '') {
    throw new Error('parseMoneyInput received an empty value');
  }
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`parseMoneyInput received an invalid amount: ${input}`);
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value)) {
    throw new Error(`parseMoneyInput received an invalid amount: ${input}`);
  }
  return takaToPoisha(value);
}

/** Format poisha as a plain taka string without grouping (e.g. "1250.50"). */
export function formatPoishaPlain(poisha: number): string {
  assertIntegerPoisha(poisha, 'poisha');
  const negative = poisha < 0;
  const abs = Math.abs(poisha);
  const taka = Math.floor(abs / POISHA_PER_TAKA);
  const paisa = abs % POISHA_PER_TAKA;
  const sign = negative ? '-' : '';
  return paisa === 0
    ? `${sign}${taka}`
    : `${sign}${taka}.${String(paisa).padStart(2, '0')}`;
}

/**
 * Format poisha for display using Intl, never `toFixed` on a float.
 *
 * @param locale 'bn' uses the Bengali locale (৳ with lakh/crore grouping).
 */
export function formatPoisha(
  poisha: number,
  locale: 'bn' | 'en' = 'bn',
  options: { withSymbol?: boolean } = {},
): string {
  assertIntegerPoisha(poisha, 'poisha');
  const { withSymbol = true } = options;
  const tag = locale === 'bn' ? 'bn-BD' : 'en-BD';

  const formatter = new Intl.NumberFormat(tag, {
    style: withSymbol ? 'currency' : 'decimal',
    currency: 'BDT',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return formatter.format(poishaToTaka(poisha));
}

/** Format a signed delta with an explicit + / − prefix. */
export function formatPoishaDelta(poisha: number, locale: 'bn' | 'en' = 'bn'): string {
  assertIntegerPoisha(poisha, 'poisha');
  const sign = poisha > 0 ? '+' : poisha < 0 ? '−' : '';
  return `${sign}${formatPoisha(Math.abs(poisha), locale)}`;
}

/** Sum a list of poisha amounts. */
export function sumPoisha(amounts: number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}

/** Clamp a poisha amount into [min, max]. */
export function clampPoisha(amountP: number, min: number, max: number): number {
  assertIntegerPoisha(amountP, 'amountP');
  return Math.min(Math.max(amountP, min), max);
}

/**
 * Distribute a total across weights without losing or inventing poisha.
 *
 * Used to spread a bill-level discount over lines. The remainder is handed
 * to the first lines so `Σ parts === total` always holds exactly.
 */
export function distributeProportionally(
  total: number,
  weights: number[],
): number[] {
  assertIntegerPoisha(total, 'total');
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (weights.length === 0) return [];
  if (weightSum === 0) {
    // Even split with remainder on the first line.
    const parts = weights.map(() => 0);
    parts[0] = total;
    return parts;
  }

  const parts = weights.map((weight) =>
    roundHalfUp((total * weight) / weightSum),
  );
  const distributed = parts.reduce((sum, part) => sum + part, 0);
  parts[0] += total - distributed;
  return parts;
}

function assertInteger(value: number, name: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer, received ${value}`);
  }
}

function assertIntegerPoisha(value: number, name: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer poisha value, received ${value}`);
  }
  if (Math.abs(value) > MAX_POISHA) {
    throw new Error(`${name} exceeds the maximum supported amount: ${value}`);
  }
}
