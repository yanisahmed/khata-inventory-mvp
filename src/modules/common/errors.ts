import type { ActionResult, ErrorCode } from '@/types/domain';

/**
 * Application error carrying a machine-readable code (plan §10.1).
 * Server actions catch these and convert them into a failed ActionResult.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    code: ErrorCode,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.fieldErrors = fieldErrors;
  }

  static unauthenticated(message = 'You must be signed in.') {
    return new AppError('UNAUTHENTICATED', message);
  }

  static forbidden(message = 'You do not have permission to do that.') {
    return new AppError('FORBIDDEN', message);
  }

  static notFound(message = 'The requested record was not found.') {
    return new AppError('NOT_FOUND', message);
  }

  static validation(
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    return new AppError('VALIDATION_FAILED', message, fieldErrors);
  }

  static insufficientStock(message: string) {
    return new AppError('INSUFFICIENT_STOCK', message);
  }

  static conflict(message: string) {
    return new AppError('CONFLICT', message);
  }

  static rateLimited(message = 'Too many requests. Please slow down.') {
    return new AppError('RATE_LIMITED', message);
  }
}

/** Narrow an unknown thrown value to an AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) {
    return new AppError('INTERNAL', error.message);
  }
  return new AppError('INTERNAL', 'An unexpected error occurred.');
}

/** Convert a thrown value into the structured failure shape. */
export function toErrorResult(error: unknown): ActionResult<never> {
  const appError = toAppError(error);
  return {
    ok: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.fieldErrors ? { fieldErrors: appError.fieldErrors } : {}),
    },
  };
}

/** Build a successful action result. */
export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}
