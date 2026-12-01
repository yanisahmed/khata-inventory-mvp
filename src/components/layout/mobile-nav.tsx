'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from '@/i18n/provider';
import { MOBILE_NAV_ITEMS } from '@/components/layout/nav-config';
import { cn } from '@/lib/utils';
import type { Permission } from '@/modules/auth/permissions';

/**
 * Mobile bottom tab bar (plan §5.1).
 * Four primary destinations; everything else lives in the "More" sheet.
 */
export function MobileNav({ permissions }: { permissions: Permission[] }) {
  const pathname = usePathname();
  const t = useTranslation();
  const allowed = new Set(permissions);
  const items = MOBILE_NAV_ITEMS.filter((item) => allowed.has(item.permission));

  return (
    <nav
      aria-label="Primary"
      className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-surface lg:hidden"
    >
      {items.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
              active ? 'text-primary' : 'text-muted',
            )}
          >
            <Icon aria-hidden="true" className="h-5 w-5" />
            <span className="max-w-full truncate px-1">
              {t(item.labelKey)}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
