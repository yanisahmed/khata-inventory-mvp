'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from '@/i18n/provider';
import { visibleNavSections } from '@/components/layout/nav-config';
import { cn } from '@/lib/utils';
import type { Permission } from '@/modules/auth/permissions';

/**
 * Desktop sidebar (plan §5.1).
 * Navigation is filtered by permission; the server enforces the same rules.
 */
export function Sidebar({
  permissions,
}: {
  permissions: Permission[];
}) {
  const pathname = usePathname();
  const t = useTranslation();
  const sections = visibleNavSections(new Set(permissions));

  return (
    <aside className="no-print hidden w-60 shrink-0 border-r border-border bg-surface lg:flex lg:flex-col">
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <div
          aria-hidden="true"
          className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] bg-primary text-sm font-bold text-primary-foreground"
        >
          খ
        </div>
        <span className="font-semibold">{t('common.appName')}</span>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto p-2">
        {sections.map((section) => (
          <div key={section.labelKey} className="mb-3">
            <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {t(section.labelKey)}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[var(--radius)] px-3 py-2 text-sm transition-colors',
                        active
                          ? 'bg-primary-soft font-medium text-primary'
                          : 'text-foreground hover:bg-surface-muted',
                      )}
                    >
                      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t(item.labelKey)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
