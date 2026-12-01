/**
 * Date helpers (plan §5.3, NFR-11).
 *
 * All timestamps are stored in UTC. Display uses the Bangladesh convention
 * DD/MM/YYYY. "Business-local day" strings ('YYYY-MM-DD') are used for
 * reconciliation rows so a day boundary is not shifted by UTC conversion.
 */

export const BD_TIME_ZONE = 'Asia/Dhaka';

/** Format a date for display (DD/MM/YYYY in Bangla, 16 Nov 2025 in English). */
export function formatDate(
  value: Date | string | number,
  locale: 'bn' | 'en' = 'bn',
): string {
  const date = toDate(value);
  const tag = locale === 'bn' ? 'bn-BD' : 'en-GB';
  return new Intl.DateTimeFormat(tag, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: BD_TIME_ZONE,
  }).format(date);
}

/** Format a date and time for display. */
export function formatDateTime(
  value: Date | string | number,
  locale: 'bn' | 'en' = 'bn',
): string {
  const date = toDate(value);
  const tag = locale === 'bn' ? 'bn-BD' : 'en-GB';
  return new Intl.DateTimeFormat(tag, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: BD_TIME_ZONE,
  }).format(date);
}

/**
 * The business-local day string ('YYYY-MM-DD') for a timestamp.
 *
 * Used as the key for cash reconciliation rows.
 */
export function toBusinessDay(value: Date | string | number = new Date()): string {
  const date = toDate(value);
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: BD_TIME_ZONE,
  }).formatToParts(date);
  const get = (type: 'year' | 'month' | 'day') =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Midnight (business-local) that starts the given day. */
export function startOfBusinessDay(day: string): Date {
  return new Date(`${day}T00:00:00.000+06:00`);
}

/** The instant just before the next business day starts. */
export function endOfBusinessDay(day: string): Date {
  return new Date(`${day}T23:59:59.999+06:00`);
}

/** Add a number of days to a day string. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000+06:00`);
  date.setDate(date.getDate() + days);
  return toBusinessDay(date);
}

/** Whole days between two day strings (b - a). */
export function daysBetween(fromDay: string, toDay: string): number {
  const from = startOfBusinessDay(fromDay).getTime();
  const to = startOfBusinessDay(toDay).getTime();
  return Math.round((to - from) / 86_400_000);
}

function toDate(value: Date | string | number): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(value)}`);
  }
  return date;
}
