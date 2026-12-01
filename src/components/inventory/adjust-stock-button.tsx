'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select, Textarea } from '@/components/ui/form';
import { adjustStockAction } from '@/modules/inventory/actions';
import { useRouter } from 'next/navigation';

/**
 * Stock adjustment form (plan §5.2, screen 14, US-07).
 *
 * Reducing the stock requires a reason and a note — the server enforces this
 * too, so a silent reduction is impossible.
 */
export interface AdjustableProduct {
  id: string;
  name: string;
  quantity: number;
  unit: string;
}

const REASONS = [
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'LOST', label: 'Lost' },
  { value: 'CORRECTION', label: 'Correction' },
  { value: 'RETURN_TO_SUPPLIER', label: 'Return to supplier' },
];

export function AdjustStockButton({
  branchId,
  products,
  label,
  title,
  quantityLabel,
  reasonLabel,
  noteLabel,
  saveLabel,
  cancelLabel,
}: {
  branchId: string;
  products: AdjustableProduct[];
  label: string;
  title: string;
  quantityLabel: string;
  reasonLabel: string;
  noteLabel: string;
  saveLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [quantityDelta, setQuantityDelta] = React.useState('0');
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await adjustStockAction({
      branchId,
      productId: String(form.get('productId') ?? ''),
      quantityDelta: Number(quantityDelta),
      reason: String(form.get('reason') ?? 'CORRECTION'),
      note: String(form.get('note') ?? ''),
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    setOpen(false);
    setQuantityDelta('0');
    router.refresh();
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>{label}</Button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <p className="text-sm font-medium">{title}</p>

        <FormField label="পণ্য" htmlFor="adjust-product" required>
          <Select id="adjust-product" name="productId" required defaultValue="">
            <option value="" disabled>
              —
            </option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name} ({product.quantity} {product.unit})
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label={quantityLabel}
          htmlFor="adjust-quantity"
          hint="ধনাত্মক সংখ্যা যোগ করবে, ঋণাত্মক সংখ্যা বাদ দেবে"
          required
        >
          <Input
            id="adjust-quantity"
            type="number"
            step="any"
            value={quantityDelta}
            onChange={(event) => setQuantityDelta(event.target.value)}
            required
          />
        </FormField>

        <FormField label={reasonLabel} htmlFor="adjust-reason" required>
          <Select id="adjust-reason" name="reason" defaultValue="CORRECTION">
            {REASONS.map((reason) => (
              <option key={reason.value} value={reason.value}>
                {reason.label}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label={noteLabel}
          htmlFor="adjust-note"
          hint="স্টক কমালে নোট লেখা আবশ্যক"
          required
        >
          <Textarea id="adjust-note" name="note" maxLength={500} required />
        </FormField>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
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
