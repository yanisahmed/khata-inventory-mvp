'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Textarea } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { createSupplierAction } from '@/modules/suppliers/actions';
import { useRouter } from 'next/navigation';

/**
 * New supplier form (plan §5.2, screen 15).
 *
 * The action resolves the actor and the business from the session, so the
 * form only sends the supplier's details.
 */
export function NewSupplierButton({ label }: { label: string }) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [openingBalanceP, setOpeningBalanceP] = React.useState(0);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await createSupplierAction({
      name: String(form.get('name') ?? ''),
      phone: String(form.get('phone') ?? '') || undefined,
      email: String(form.get('email') ?? '') || undefined,
      address: String(form.get('address') ?? '') || undefined,
      notes: String(form.get('notes') ?? '') || undefined,
      openingBalanceP,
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
      <Button onClick={() => setOpen(true)}>{label}</Button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormField label="নাম" htmlFor="supplier-name" required>
          <Input id="supplier-name" name="name" required maxLength={120} />
        </FormField>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="ফোন" htmlFor="supplier-phone">
            <Input id="supplier-phone" name="phone" maxLength={32} />
          </FormField>

          <FormField label="ইমেইল" htmlFor="supplier-email">
            <Input id="supplier-email" name="email" type="email" maxLength={120} />
          </FormField>
        </div>

        <FormField label="ঠিকানা" htmlFor="supplier-address">
          <Input id="supplier-address" name="address" maxLength={300} />
        </FormField>

        <FormField
          label="প্রারম্ভিক ব্যালেন্স"
          htmlFor="supplier-opening"
          hint="যে পরিমাণটি আগে থেকেই আপনি পরিশোধ করেনি"
        >
          <MoneyInput
            id="supplier-opening"
            valueP={openingBalanceP}
            onValueChange={setOpeningBalanceP}
            className="max-w-48"
          />
        </FormField>

        <FormField label="নোট" htmlFor="supplier-notes">
          <Textarea id="supplier-notes" name="notes" maxLength={500} />
        </FormField>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            বাতিল
          </Button>
        </div>
      </form>
    </div>
  );
}
