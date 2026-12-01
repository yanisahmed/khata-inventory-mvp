'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { recordCustomerPaymentAction } from '@/modules/customers/actions';
import { useRouter } from 'next/navigation';

/**
 * Record a payment against a customer's khata (plan §5.2, screen 16).
 *
 * The form sends only the payment details — the actor, the business and the
 * customer's identity are resolved on the server.
 */
export interface CustomerPaymentAccount {
  id: string;
  name: string;
  type: string;
}

export function RecordCustomerPaymentButton({
  customerId,
  customerName,
  outstandingP,
  branchId,
  accounts,
  label,
  saveLabel,
  cancelLabel,
  amountLabel,
  accountLabel,
  methodLabel,
  referenceLabel,
  noteLabel,
}: {
  customerId: string;
  customerName: string;
  outstandingP: number;
  branchId: string;
  accounts: CustomerPaymentAccount[];
  label: string;
  saveLabel: string;
  cancelLabel: string;
  amountLabel: string;
  accountLabel: string;
  methodLabel: string;
  referenceLabel: string;
  noteLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [amountP, setAmountP] = React.useState(outstandingP);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await recordCustomerPaymentAction({
      customerId,
      branchId,
      cashAccountId: String(form.get('cashAccountId') ?? ''),
      method: String(form.get('method') ?? 'CASH'),
      provider: form.get('provider')
        ? String(form.get('provider'))
        : undefined,
      amountP,
      referenceNo: String(form.get('referenceNo') ?? '') || undefined,
      note: String(form.get('note') ?? '') || undefined,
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
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <p className="text-sm font-medium">
          {customerName} — {amountLabel}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={amountLabel} htmlFor={`payment-amount-${customerId}`} required>
            <MoneyInput
              id={`payment-amount-${customerId}`}
              valueP={amountP}
              onValueChange={setAmountP}
              className="max-w-48"
            />
          </FormField>

          <FormField label={accountLabel} htmlFor={`payment-account-${customerId}`} required>
            <Select id={`payment-account-${customerId}`} name="cashAccountId" required>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={methodLabel} htmlFor={`payment-method-${customerId}`}>
            <Select id={`payment-method-${customerId}`} name="method" defaultValue="CASH">
              <option value="CASH">CASH</option>
              <option value="BANK">BANK</option>
              <option value="MFS">MFS</option>
            </Select>
          </FormField>

          <FormField label={referenceLabel} htmlFor={`payment-reference-${customerId}`}>
            <Input id={`payment-reference-${customerId}`} name="referenceNo" maxLength={64} />
          </FormField>
        </div>

        <FormField label={noteLabel} htmlFor={`payment-note-${customerId}`}>
          <Input id={`payment-note-${customerId}`} name="note" maxLength={500} />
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
