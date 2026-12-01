import * as React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatPoisha } from '@/modules/common/money';
import { formatDate, formatDateTime } from '@/modules/common/dates';
import type { Locale } from '@/types/domain';

/** Shared display primitives (plan §5.3). */

export function MoneyText({
  poisha,
  locale = 'bn',
  className,
  signed = false,
}: {
  poisha: number;
  locale?: Locale;
  className?: string;
  signed?: boolean;
}) {
  const prefix = signed && poisha > 0 ? '+' : '';
  return (
    <span className={cn('tnum', className)}>
      {prefix}
      {formatPoisha(poisha, locale)}
    </span>
  );
}

export function DateText({
  value,
  locale = 'bn',
  withTime = false,
  className,
}: {
  value: Date | string | number;
  locale?: Locale;
  withTime?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('tnum', className)}>
      {withTime ? formatDateTime(value, locale) : formatDate(value, locale)}
    </span>
  );
}

/**
 * Dashboard metric card.
 *
 * `tone` colours the accent but the label text always carries the meaning —
 * colour is never the sole signal (NFR-10).
 */
export function MetricCard({
  label,
  value,
  hint,
  tone = 'default',
  icon,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'destructive';
  icon?: React.ReactNode;
  className?: string;
}) {
  const toneClass = {
    default: 'text-foreground',
    primary: 'text-primary',
    success: 'text-success',
    warning: 'text-accent',
    destructive: 'text-destructive',
  }[tone];

  return (
    <Card className={cn('overflow-hidden', className)}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium uppercase tracking-wide text-muted">
              {label}
            </p>
            <p className={cn('mt-1.5 text-2xl font-semibold tnum', toneClass)}>
              {value}
            </p>
            {hint ? (
              <p className="mt-1 text-xs leading-snug text-muted">{hint}</p>
            ) : null}
          </div>
          {icon ? (
            <div className="shrink-0 rounded-[var(--radius)] bg-surface-muted p-2 text-muted">
              {icon}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 rounded-[var(--radius)] border border-dashed border-border-strong px-6 py-12 text-center',
        className,
      )}
    >
      {icon ? <div className="text-muted">{icon}</div> : null}
      <p className="font-medium">{title}</p>
      {description ? (
        <p className="max-w-sm text-sm text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Section heading used across the app shell and pages. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-0.5 text-sm text-muted">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
