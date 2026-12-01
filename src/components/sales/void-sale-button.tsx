'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Textarea } from '@/components/ui/form';
import { voidSaleAction } from '@/modules/sales/actions';
import { useRouter } from 'next/navigation';

/**
 * Void a sale (plan §5.2, screen 12, US-08).
 *
 * A void never deletes the sale — it reverses the stock, the cash and the
 * receivable and marks the record voided. The reason is required so the
 * reversal is auditable.
 */
export function VoidSaleButton({
  saleId,
  invoiceNumber,
  label,
  title,
  reasonLabel,
  saveLabel,
  cancelLabel,
}: {
  saleId: string;
  invoiceNumber: string;
  label: string;
  title: string;
  reasonLabel: string;
  saveLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await voidSaleAction({
      saleId,
      reason: String(form.get('reason') ?? ''),
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <p className="text-sm font-medium">
          {title} — {invoiceNumber}
        </p>

        <FormField label={reasonLabel} htmlFor={`void-reason-${saleId}`} required>
          <Textarea id={`void-reason-${saleId}`} name="reason" maxLength={500} required />
        </FormField>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" variant="destructive" disabled={pending}>
            {pending ? '…' : saveLabel}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            {cancelLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
