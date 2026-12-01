/**
 * Pagination helpers (plan §7.2 NFR-2): server-side pagination, default 25 rows,
 * hard cap of 200 to bound query cost.
 */

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 200;

export interface Pagination {
  page: number;
  pageSize: number;
  skip: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

/** Normalise raw page/pageSize input into a safe pagination descriptor. */
export function resolvePagination(input?: {
  page?: number | string | null;
  pageSize?: number | string | null;
}): Pagination {
  const rawPage = toPositiveInt(input?.page, 1);
  const rawSize = toPositiveInt(input?.pageSize, DEFAULT_PAGE_SIZE);
  const pageSize = Math.min(rawSize, MAX_PAGE_SIZE);
  return {
    page: rawPage,
    pageSize,
    skip: (rawPage - 1) * pageSize,
  };
}

/** Wrap a slice of results with pagination metadata. */
export function toPageResult<T>(
  items: T[],
  total: number,
  pagination: Pagination,
): PageResult<T> {
  return {
    items,
    total,
    page: pagination.page,
    pageSize: pagination.pageSize,
    pageCount: Math.max(1, Math.ceil(total / pagination.pageSize)),
  };
}

function toPositiveInt(
  value: number | string | null | undefined,
  fallback: number,
): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}
