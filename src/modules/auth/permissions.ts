import type { Role } from '@/types/domain';

/**
 * Permission model (plan §13).
 *
 * Permissions are a static map so the whole matrix is auditable in one place
 * and testable without touching the database. Every server action checks a
 * permission here — authorisation is never inferred from a client-supplied
 * role or business id.
 */
export type Permission =
  | 'DASHBOARD_VIEW'
  | 'SALE_CREATE'
  | 'SALE_VIEW_ALL'
  | 'SALE_VIEW_OWN'
  | 'SALE_VOID'
  | 'SALE_RETURN'
  | 'PRODUCT_VIEW'
  | 'PRODUCT_WRITE'
  | 'PRODUCT_ARCHIVE'
  | 'STOCK_VIEW'
  | 'STOCK_ADJUST'
  | 'STOCK_OPENING'
  | 'CUSTOMER_VIEW'
  | 'CUSTOMER_WRITE'
  | 'CUSTOMER_PAYMENT'
  | 'CUSTOMER_WRITE_OFF'
  | 'SUPPLIER_VIEW'
  | 'SUPPLIER_WRITE'
  | 'SUPPLIER_PAYMENT'
  | 'PURCHASE_VIEW'
  | 'PURCHASE_WRITE'
  | 'CASH_ACCOUNT_MANAGE'
  | 'CASH_RECONCILE'
  | 'EXPENSE_CREATE'
  | 'EXPENSE_VOID'
  | 'REPORT_VIEW'
  | 'TEAM_MANAGE'
  | 'BUSINESS_SETTINGS'
  | 'BRANCH_MANAGE'
  | 'AUDIT_VIEW'
  | 'DATA_EXPORT'
  | 'ACCOUNT_DELETE';

const OWNER_PERMISSIONS: Permission[] = [
  'DASHBOARD_VIEW',
  'SALE_CREATE',
  'SALE_VIEW_ALL',
  'SALE_VIEW_OWN',
  'SALE_VOID',
  'SALE_RETURN',
  'PRODUCT_VIEW',
  'PRODUCT_WRITE',
  'PRODUCT_ARCHIVE',
  'STOCK_VIEW',
  'STOCK_ADJUST',
  'STOCK_OPENING',
  'CUSTOMER_VIEW',
  'CUSTOMER_WRITE',
  'CUSTOMER_PAYMENT',
  'CUSTOMER_WRITE_OFF',
  'SUPPLIER_VIEW',
  'SUPPLIER_WRITE',
  'SUPPLIER_PAYMENT',
  'PURCHASE_VIEW',
  'PURCHASE_WRITE',
  'CASH_ACCOUNT_MANAGE',
  'CASH_RECONCILE',
  'EXPENSE_CREATE',
  'EXPENSE_VOID',
  'REPORT_VIEW',
  'TEAM_MANAGE',
  'BUSINESS_SETTINGS',
  'BRANCH_MANAGE',
  'AUDIT_VIEW',
  'DATA_EXPORT',
  'ACCOUNT_DELETE',
];

const MANAGER_PERMISSIONS: Permission[] = [
  'DASHBOARD_VIEW',
  'SALE_CREATE',
  'SALE_VIEW_ALL',
  'SALE_VIEW_OWN',
  'SALE_VOID',
  'SALE_RETURN',
  'PRODUCT_VIEW',
  'PRODUCT_WRITE',
  'PRODUCT_ARCHIVE',
  'STOCK_VIEW',
  'STOCK_ADJUST',
  'STOCK_OPENING',
  'CUSTOMER_VIEW',
  'CUSTOMER_WRITE',
  'CUSTOMER_PAYMENT',
  'CUSTOMER_WRITE_OFF',
  'SUPPLIER_VIEW',
  'SUPPLIER_WRITE',
  'SUPPLIER_PAYMENT',
  'PURCHASE_VIEW',
  'PURCHASE_WRITE',
  'CASH_ACCOUNT_MANAGE',
  'CASH_RECONCILE',
  'EXPENSE_CREATE',
  'EXPENSE_VOID',
  'REPORT_VIEW',
  'BRANCH_MANAGE',
  'AUDIT_VIEW',
  'DATA_EXPORT',
];

const CASHIER_PERMISSIONS: Permission[] = [
  'DASHBOARD_VIEW',
  'SALE_CREATE',
  'SALE_VIEW_OWN',
  'PRODUCT_VIEW',
  'STOCK_VIEW',
  'CUSTOMER_VIEW',
  'CUSTOMER_WRITE',
  'CUSTOMER_PAYMENT',
  'SUPPLIER_VIEW',
  'SUPPLIER_PAYMENT',
  'PURCHASE_VIEW',
  'EXPENSE_CREATE',
];

const INVENTORY_PERMISSIONS: Permission[] = [
  'DASHBOARD_VIEW',
  'PRODUCT_VIEW',
  'PRODUCT_WRITE',
  'PRODUCT_ARCHIVE',
  'STOCK_VIEW',
  'STOCK_ADJUST',
  'STOCK_OPENING',
  'SUPPLIER_VIEW',
  'SUPPLIER_WRITE',
  'PURCHASE_VIEW',
  'PURCHASE_WRITE',
];

/** The authorisation matrix (plan §13). */
export const PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(OWNER_PERMISSIONS),
  MANAGER: new Set(MANAGER_PERMISSIONS),
  CASHIER: new Set(CASHIER_PERMISSIONS),
  INVENTORY: new Set(INVENTORY_PERMISSIONS),
};

/** True when the role holds the permission. */
export function hasPermission(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].has(permission);
}

/** All permissions for a role, as an array. */
export function permissionsFor(role: Role): Permission[] {
  return [...PERMISSIONS[role]];
}

export const ALL_ROLES: Role[] = ['OWNER', 'MANAGER', 'CASHIER', 'INVENTORY'];
