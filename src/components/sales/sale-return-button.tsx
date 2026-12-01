'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form';
import { createSaleReturnAction } from '@/modules/sales/actions';
import { useRouter } from 'next/navigation';

/**
 * Return part of a sale (plan §5.2, screen 12, US-09).
 *
 * The return reverses only the selected lines — the quantity still on the
 * customer is shown so the form cannot return more than was sold.
 */
export interface ReturnableLine {
  productId: string;
  name: string;
  quantity: number;
  returnedQuantity: number;
  unit: string;
}

export function SaleReturnButton({
  saleId,
  invoiceNumber,
  lines,
  label,
  title,
  quantityLabel,
  reasonLabel,
  methodLabel,
  saveLabel,
  cancelLabel,
}: {
  saleId: string;
  invoiceNumber: string;
  lines: ReturnableLine[];
  label: string;
  title: string;
  quantityLabel: string;
  reasonLabel: string;
  methodLabel: string;
  saveLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [quantities, setQuantities] = React.useState<Record<string, string>>({});
  const router = useRouter();

  const returnableLines = lines.filter(
    (line) => line.returnedQuantity < line.quantity,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const items = returnableLines
      .map((line) => ({
        productId: line.productId,
        quantity: Number(quantities[line.productId] ?? 0),
      }))
      .filter((item) => item.quantity > 0);

    if (items.length === 0) {
      setPending(false);
      setError('Select at least one item to return.');
      return;
    }

    const result = await createSaleReturnAction({
      saleId,
      items,
      reason: String(form.get('reason') ?? '') || undefined,
      refundMethod: String(form.get('refundMethod') ?? 'CREDIT_NOTE'),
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

        {returnableLines.length === 0 ? (
          <p className="text-sm text-muted">Every item on this sale has been returned.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {returnableLines.map((line) => (
              <FormField
                key={line.productId}
                label={`${line.name} — ${quantityLabel}: ${line.quantity - line.returnedQuantity} ${line.unit}`}
                htmlFor={`return-qty-${saleId}-${line.productId}`}
              >
                <Input
                  id={`return-qty-${saleId}-${line.productId}`}
                  type="number"
                  min={0}
                  max={line.quantity - line.returnedQuantity}
                  step="any"
                  value={quantities[line.productId] ?? ''}
                  onChange={(event) =>
                    setQuantities((current) => ({
                      ...current,
                      [line.productId]: event.target.value,
                    }))
                  }
                />
              </FormField>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={methodLabel} htmlFor={`return-method-${saleId}`}>
            <Select id={`return-method-${saleId}`} name="refundMethod" defaultValue="CREDIT_NOTE">
              <option value="CREDIT_NOTE">Credit note</option>
              <option value="CASH">Cash refund</option>
            </Select>
          </FormField>

          <FormField label={reasonLabel} htmlFor={`return-reason-${saleId}`}>
            <Input id={`return-reason-${saleId}`} name="reason" maxLength={500} />
          </FormField>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={pending || returnableLines.length === 0}>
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
