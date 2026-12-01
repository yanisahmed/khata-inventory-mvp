'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { useTranslation } from '@/i18n/provider';
import { setLocaleAction, switchBranchAction } from '@/modules/auth/actions';
import {
  Select,
} from '@/components/ui/form';
import { cn } from '@/lib/utils';
import type { Locale } from '@/types/domain';

/**
 * Top bar (plan §5.1): business switcher, branch switcher, language toggle.
 * The active business is stored in a cookie; the server re-resolves it from
 * the membership on every request, so a forged cookie grants nothing.
 */

export interface BranchOption {
  id: string;
  name: string;
  code: string;
}

export function TopBar({
  businessName,
  branches,
  activeBranchId,
  locale,
  userName,
}: {
  businessName: string;
  branches: BranchOption[];
  activeBranchId: string | null;
  locale: Locale;
  userName: string;
}) {
  const t = useTranslation();
  const router = useRouter();
  const [, startTransition] = useTransition();

  const switchBranch = (branchId: string) => {
    startTransition(async () => {
      await switchBranchAction(branchId);
      router.refresh();
    });
  };

  const switchLocale = (next: Locale) => {
    startTransition(async () => {
      await setLocaleAction(next);
      router.refresh();
    });
  };

  return (
    <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius)] bg-primary text-sm font-bold text-primary-foreground lg:hidden"
        >
          খ
        </span>
        <span className="hidden truncate font-medium sm:inline">
          {businessName}
        </span>
      </div>

      {branches.length > 0 ? (
        <Select
          aria-label={t('common.selectBranch')}
          className="h-9 w-auto min-w-28 text-sm"
          value={activeBranchId ?? ''}
          onChange={(event) => switchBranch(event.target.value)}
        >
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </Select>
      ) : null}

      <div
        role="group"
        aria-label={t('common.languageSwitch')}
        className="flex rounded-[var(--radius)] border border-border p-0.5"
      >
        {(['bn', 'en'] as Locale[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => switchLocale(option)}
            aria-pressed={locale === option}
            className={cn(
              'rounded-[6px] px-2 py-1 text-xs font-medium transition-colors',
              locale === option
                ? 'bg-primary text-primary-foreground'
                : 'text-muted hover:bg-surface-muted',
            )}
          >
            {option === 'bn' ? 'বাংলা' : 'EN'}
          </button>
        ))}
      </div>

      <span className="hidden max-w-32 truncate text-sm text-muted md:inline">
        {userName}
      </span>
    </header>
  );
}
