/**
 * Shared domain types (plan §9).
 *
 * Money is ALWAYS an integer count of poisha (1 BDT = 100 poisha). Fields
 * carrying money end in `P`. Percentages are basis points (`Bps`).
 */

export type Id = string;

export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'INVENTORY';

export type PaymentMethod = 'CASH' | 'BANK' | 'MFS';

export type MfsProvider = 'BKASH' | 'NAGAD' | 'ROCKET' | 'OTHER';

export type Locale = 'bn' | 'en';

export type BusinessType = 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTION' | 'SERVICE';

export type Unit =
  | 'PCS'
  | 'KG'
  | 'G'
  | 'L'
  | 'ML'
  | 'BOX'
  | 'PACK'
  | 'DOZEN'
  | 'METER';

export interface MoneyBreakdown {
  subtotalP: number;
  discountP: number;
  taxP: number;
  totalP: number;
}

export type SaleStatus = 'COMPLETED' | 'PARTIALLY_PAID' | 'VOIDED';

export type PaymentMode = 'CASH' | 'CREDIT' | 'SPLIT';

export type PurchaseStatus = 'DRAFT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';

export type StockMovementReason =
  | 'OPENING'
  | 'PURCHASE_IN'
  | 'PURCHASE_RETURN'
  | 'SALE_OUT'
  | 'SALE_RETURN'
  | 'ADJUSTMENT_DAMAGED'
  | 'ADJUSTMENT_EXPIRED'
  | 'ADJUSTMENT_LOST'
  | 'ADJUSTMENT_CORRECTION'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'VOID_REVERSAL';

export type CustomerLedgerType =
  | 'OPENING'
  | 'SALE_CREDIT'
  | 'PAYMENT'
  | 'SALE_RETURN'
  | 'ADJUSTMENT'
  | 'CREDIT_NOTE'
  | 'WRITE_OFF';

export type SupplierLedgerType =
  | 'OPENING'
  | 'PURCHASE_CREDIT'
  | 'PURCHASE_PAYMENT'
  | 'PURCHASE_RETURN'
  | 'ADJUSTMENT';

export type ExpenseCategory =
  | 'RENT'
  | 'SALARY'
  | 'UTILITIES'
  | 'TRANSPORT'
  | 'PACKAGING'
  | 'MARKETING'
  | 'MAINTENANCE'
  | 'TAX'
  | 'OTHER';

export type ExpenseClassification = 'OPERATING' | 'OTHER';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'VOID'
  | 'RETURN'
  | 'ADJUSTMENT'
  | 'PAYMENT'
  | 'LOGIN'
  | 'LOGOUT'
  | 'ROLE_CHANGE'
  | 'EXPORT'
  | 'RECONCILE';

export type NotificationType =
  | 'LOW_STOCK'
  | 'CREDIT_OVERDUE'
  | 'SUPPLIER_DUE'
  | 'SYSTEM';

export interface SaleItem {
  productId: Id;
  name: string;
  sku?: string;
  barcode?: string;
  quantity: number;
  unit: Unit;
  unitPriceP: number;
  /** Line-level discount in poisha (total across the line, not per unit). */
  discountP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
  /** Cost snapshot (per unit) taken from WAC at sale time — drives COGS. */
  unitCostP: number;
  cogsP: number;
  returnedQuantity: number;
}

export interface PurchaseItem {
  productId: Id;
  name: string;
  sku?: string;
  quantityOrdered: number;
  quantityReceived: number;
  unitCostP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
  quantityReturned: number;
}

/** Resolved authorization context — always derived from the session. */
export interface AppContext {
  userId: Id;
  businessId: Id;
  branchIds: Id[];
  role: Role;
  locale: Locale;
}

/** Structured result returned by every server action (plan §10.1). */
export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: ErrorCode;
        message: string;
        fieldErrors?: Record<string, string[]>;
      };
    };

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'INSUFFICIENT_STOCK'
  | 'IDEMPOTENCY_REPLAY'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL';
