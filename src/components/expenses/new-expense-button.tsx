'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select, Textarea } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { createExpenseAction } from '@/modules/expenses/actions';
import { useRouter } from 'next/navigation';

/**
 * New expense form (plan §5.2, screen 21).
 *
 * The amount is held as integer poisha; the server validates it again
 * before anything is written.
 */

export interface ExpenseCashAccountOption {
  id: string;
  name: string;
}

export function NewExpenseButton({
  label,
  branchId,
  cashAccounts,
}: {
  label: string;
  branchId: string;
  cashAccounts: ExpenseCashAccountOption[];
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [amountP, setAmountP] = React.useState(0);
  const [cashAccountId, setCashAccountId] = React.useState(
    cashAccounts[0]?.id ?? '',
  );
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await createExpenseAction({
      branchId,
      category: String(form.get('category') ?? 'OTHER'),
      classification: String(form.get('classification') ?? 'OPERATING'),
      amountP,
      method: String(form.get('method') ?? 'CASH'),
      cashAccountId,
      vendor: String(form.get('vendor') ?? '') || undefined,
      note: String(form.get('note') ?? '') || undefined,
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    setOpen(false);
    setAmountP(0);
    router.refresh();
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>{label}</Button>;
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="খরচের ধরন" htmlFor="expense-category" required>
            <Select id="expense-category" name="category" defaultValue="RENT">
              <option value="RENT">ভাড়া</option>
              <option value="SALARY">বেতন</option>
              <option value="UTILITIES">ইউটিলিটি</option>
              <option value="TRANSPORT">পরিবহন</option>
              <option value="PACKAGING">প্যাকেজিং</option>
              <option value="MARKETING">মার্কেটিং</option>
              <option value="MAINTENANCE">রক্ষণাবেক্ষণ</option>
              <option value="TAX">কর</option>
              <option value="OTHER">অন্যান্য</option>
            </Select>
          </FormField>

          <FormField label="শ্রেণি" htmlFor="expense-classification" required>
            <Select
              id="expense-classification"
              name="classification"
              defaultValue="OPERATING"
            >
              <option value="OPERATING">পরিচালনা</option>
              <option value="OTHER">অন্যান্য</option>
            </Select>
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="পরিমাণ (টাকা)" htmlFor="expense-amount" required>
            <MoneyInput
              id="expense-amount"
              valueP={amountP}
              onValueChange={setAmountP}
            />
          </FormField>

          <FormField label="পেমেন্ট পদ্ধতি" htmlFor="expense-method" required>
            <Select id="expense-method" name="method" defaultValue="CASH">
              <option value="CASH">নগদ</option>
              <option value="BANK">ব্যাংক</option>
              <option value="MFS">মোবাইল ব্যাংকিং</option>
            </Select>
          </FormField>
        </div>

        <FormField label="অ্যাকাউন্ট" htmlFor="expense-account" required>
          <Select
            id="expense-account"
            value={cashAccountId}
            onChange={(event) => setCashAccountId(event.target.value)}
          >
            {cashAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="বিক্রেতা" htmlFor="expense-vendor">
            <Input id="expense-vendor" name="vendor" maxLength={120} />
          </FormField>

          <FormField label="নোট" htmlFor="expense-note">
            <Textarea id="expense-note" name="note" maxLength={500} />
          </FormField>
        </div>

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
