'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Select, Textarea } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { reconcileCashDayAction } from '@/modules/payments/actions';
import { useRouter } from 'next/navigation';

/**
 * Reconcile a cash day (plan §5.2, screen 20, US-11).
 *
 * The expected closing balance is computed on the server from the cashbook;
 * the user only enters what they counted.
 */

export interface ReconcileAccountOption {
  id: string;
  name: string;
}

export function ReconcileCashDayForm({
  branchId,
  date,
  accounts,
}: {
  branchId: string;
  date: string;
  accounts: ReconcileAccountOption[];
}) {
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [countedP, setCountedP] = React.useState(0);
  const [cashAccountId, setCashAccountId] = React.useState(
    accounts[0]?.id ?? '',
  );
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await reconcileCashDayAction({
      branchId,
      cashAccountId,
      date,
      countedP,
      note: String(form.get('note') ?? '') || undefined,
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    router.refresh();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-[var(--radius)] border border-border bg-surface p-4"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="অ্যাকাউন্ট" htmlFor="reconcile-account" required>
          <Select
            id="reconcile-account"
            value={cashAccountId}
            onChange={(event) => setCashAccountId(event.target.value)}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField label="গোনা হয়েছে" htmlFor="reconcile-counted" required>
          <MoneyInput
            id="reconcile-counted"
            valueP={countedP}
            onValueChange={setCountedP}
          />
        </FormField>

        <FormField label="নোট" htmlFor="reconcile-note">
          <Textarea id="reconcile-note" name="note" maxLength={500} />
        </FormField>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? 'সংরক্ষণ হচ্ছে…' : 'দিন বন্ধ করুন'}
        </Button>
      </div>
    </form>
  );
}
