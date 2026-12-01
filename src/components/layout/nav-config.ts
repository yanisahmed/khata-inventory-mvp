import {
  LayoutDashboard,
  ScanBarcode,
  ReceiptText,
  Package,
  Boxes,
  BookUser,
  Truck,
  ClipboardList,
  Wallet,
  Receipt,
  BarChart3,
  Users,
  Settings,
} from 'lucide-react';
import type { Permission } from '@/modules/auth/permissions';
import type { TranslationKey } from '@/i18n';
import type { Locale } from '@/types/domain';

/**
 * Navigation model (plan §5.1).
 *
 * Each item declares the permission required to see it, so the sidebar and
 * the server-side checks stay in step — the server remains the authority.
 */

export interface NavItem {
  href: string;
  labelKey: TranslationKey;
  icon: typeof LayoutDashboard;
  permission: Permission;
  /** Shown in the mobile bottom tab bar. */
  primary?: boolean;
}

export interface NavSection {
  labelKey: TranslationKey;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    labelKey: 'common.dashboard',
    items: [
      {
        href: '/dashboard',
        labelKey: 'common.dashboard',
        icon: LayoutDashboard,
        permission: 'DASHBOARD_VIEW',
        primary: true,
      },
      {
        href: '/pos',
        labelKey: 'nav.pos',
        icon: ScanBarcode,
        permission: 'SALE_CREATE',
        primary: true,
      },
      {
        href: '/sales',
        labelKey: 'nav.sales',
        icon: ReceiptText,
        permission: 'SALE_VIEW_OWN',
      },
    ],
  },
  {
    labelKey: 'nav.inventory',
    items: [
      {
        href: '/products',
        labelKey: 'nav.products',
        icon: Package,
        permission: 'PRODUCT_VIEW',
        primary: true,
      },
      {
        href: '/inventory',
        labelKey: 'nav.inventory',
        icon: Boxes,
        permission: 'STOCK_VIEW',
      },
    ],
  },
  {
    labelKey: 'nav.customers',
    items: [
      {
        href: '/customers',
        labelKey: 'nav.customers',
        icon: BookUser,
        permission: 'CUSTOMER_VIEW',
        primary: true,
      },
      {
        href: '/suppliers',
        labelKey: 'nav.suppliers',
        icon: Truck,
        permission: 'SUPPLIER_VIEW',
      },
      {
        href: '/purchases',
        labelKey: 'nav.purchases',
        icon: ClipboardList,
        permission: 'PURCHASE_VIEW',
      },
    ],
  },
  {
    labelKey: 'nav.payments',
    items: [
      {
        href: '/payments',
        labelKey: 'nav.payments',
        icon: Wallet,
        permission: 'SALE_CREATE',
      },
      {
        href: '/expenses',
        labelKey: 'nav.expenses',
        icon: Receipt,
        permission: 'EXPENSE_CREATE',
      },
    ],
  },
  {
    labelKey: 'nav.reports',
    items: [
      {
        href: '/reports',
        labelKey: 'nav.reports',
        icon: BarChart3,
        permission: 'REPORT_VIEW',
      },
      {
        href: '/team',
        labelKey: 'nav.team',
        icon: Users,
        permission: 'TEAM_MANAGE',
      },
      {
        href: '/settings',
        labelKey: 'nav.settings',
        icon: Settings,
        permission: 'BUSINESS_SETTINGS',
      },
    ],
  },
];

/** The mobile bottom tab bar items (plan §5.1). */
export const MOBILE_NAV_ITEMS = NAV_SECTIONS.flatMap((section) =>
  section.items.filter((item) => item.primary),
).slice(0, 4);

/** Filter the navigation for the given permissions. */
export function visibleNavSections(
  permissions: ReadonlySet<Permission>,
): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => permissions.has(item.permission)),
  })).filter((section) => section.items.length > 0);
}

/** The locale-aware label for a navigation item. */
export function navLabel(
  labelKey: TranslationKey,
  locale: Locale,
  translate: (key: TranslationKey) => string,
): string {
  void locale;
  return translate(labelKey);
}
