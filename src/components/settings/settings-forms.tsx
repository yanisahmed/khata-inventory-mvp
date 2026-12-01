'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import {
  createBranchAction,
  createCashAccountAction,
  updateBusinessSettingsAction,
} from '@/modules/settings/actions';
import { useRouter } from 'next/navigation';

/**
 * Settings forms (plan §5.2, screen 24).
 *
 * The tax rate is entered as a percentage and converted to basis points by
 * the server, so the checkout never has to round.
 */

export function BusinessSettingsForm({
  name,
  type,
  addressLine,
  city,
  phone,
  email,
  taxRateBps,
  taxInclusive,
  creditLimitEnabled,
  lowStockNotificationsEnabled,
  labels,
}: {
  name: string;
  type: string;
  addressLine?: string;
  city?: string;
  phone?: string;
  email?: string;
  taxRateBps: number;
  taxInclusive: boolean;
  creditLimitEnabled: boolean;
  lowStockNotificationsEnabled: boolean;
  labels: {
    businessName: string;
    businessType: string;
    address: string;
    city: string;
    phone: string;
    email: string;
    taxRate: string;
    taxInclusive: string;
    creditLimitMode: string;
    lowStock: string;
    save: string;
    cancel: string;
  };
}) {
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [taxRatePercent, setTaxRatePercent] = React.useState(
    String(taxRateBps / 100),
  );
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await updateBusinessSettingsAction({
      name: String(form.get('name') ?? ''),
      type: String(form.get('type') ?? 'RETAIL'),
      addressLine: String(form.get('addressLine') ?? '') || undefined,
      city: String(form.get('city') ?? '') || undefined,
      phone: String(form.get('phone') ?? '') || undefined,
      email: String(form.get('email') ?? '') || undefined,
      taxRatePercent: Number(taxRatePercent),
      taxInclusive: form.get('taxInclusive') === 'on',
      creditLimitEnabled: form.get('creditLimitEnabled') === 'on',
      lowStockNotificationsEnabled:
        form.get('lowStockNotificationsEnabled') === 'on',
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <FormField label={labels.businessName} htmlFor="settings-name" required>
        <Input id="settings-name" name="name" defaultValue={name} required maxLength={120} />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={labels.businessType} htmlFor="settings-type">
          <Select id="settings-type" name="type" defaultValue={type}>
            <option value="RETAIL">RETAIL</option>
            <option value="WHOLESALE">WHOLESALE</option>
            <option value="DISTRIBUTION">DISTRIBUTION</option>
            <option value="SERVICE">SERVICE</option>
          </Select>
        </FormField>

        <FormField label={labels.taxRate} htmlFor="settings-tax">
          <Input
            id="settings-tax"
            type="number"
            min={0}
            max={100}
            step="any"
            value={taxRatePercent}
            onChange={(event) => setTaxRatePercent(event.target.value)}
          />
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={labels.address} htmlFor="settings-address">
          <Input
            id="settings-address"
            name="addressLine"
            defaultValue={addressLine ?? ''}
            maxLength={200}
          />
        </FormField>

        <FormField label={labels.city} htmlFor="settings-city">
          <Input id="settings-city" name="city" defaultValue={city ?? ''} maxLength={80} />
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={labels.phone} htmlFor="settings-phone">
          <Input id="settings-phone" name="phone" defaultValue={phone ?? ''} maxLength={40} />
        </FormField>

        <FormField label={labels.email} htmlFor="settings-email">
          <Input
            id="settings-email"
            name="email"
            type="email"
            defaultValue={email ?? ''}
            maxLength={254}
          />
        </FormField>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="taxInclusive"
          defaultChecked={taxInclusive}
          className="h-4 w-4 rounded border-border"
        />
        {labels.taxInclusive}
      </label>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="creditLimitEnabled"
          defaultChecked={creditLimitEnabled}
          className="h-4 w-4 rounded border-border"
        />
        {labels.creditLimitMode}
      </label>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="lowStockNotificationsEnabled"
          defaultChecked={lowStockNotificationsEnabled}
          className="h-4 w-4 rounded border-border"
        />
        {labels.lowStock}
      </label>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? '…' : labels.save}
        </Button>
      </div>
    </form>
  );
}

/** Create a branch. */
export function NewBranchButton({
  label,
  title,
  nameLabel,
  codeLabel,
  addressLabel,
  phoneLabel,
  saveLabel,
  cancelLabel,
}: {
  label: string;
  title: string;
  nameLabel: string;
  codeLabel: string;
  addressLabel: string;
  phoneLabel: string;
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

    const result = await createBranchAction({
      name: String(form.get('name') ?? ''),
      code: String(form.get('code') ?? ''),
      addressLine: String(form.get('addressLine') ?? '') || undefined,
      phone: String(form.get('phone') ?? '') || undefined,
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
        <p className="text-sm font-medium">{title}</p>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={nameLabel} htmlFor="branch-name" required>
            <Input id="branch-name" name="name" required maxLength={120} />
          </FormField>

          <FormField label={codeLabel} htmlFor="branch-code" required>
            <Input id="branch-code" name="code" required maxLength={20} />
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={addressLabel} htmlFor="branch-address">
            <Input id="branch-address" name="addressLine" maxLength={200} />
          </FormField>

          <FormField label={phoneLabel} htmlFor="branch-phone">
            <Input id="branch-phone" name="phone" maxLength={40} />
          </FormField>
        </div>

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

/** Create a cash account. */
export function NewCashAccountButton({
  label,
  title,
  nameLabel,
  typeLabel,
  openingLabel,
  saveLabel,
  cancelLabel,
  branchId,
}: {
  label: string;
  title: string;
  nameLabel: string;
  typeLabel: string;
  openingLabel: string;
  saveLabel: string;
  cancelLabel: string;
  branchId: string;
}) {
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

    const result = await createCashAccountAction({
      branchId: branchId || null,
      name: String(form.get('name') ?? ''),
      type: String(form.get('type') ?? 'CASH'),
      provider: form.get('provider')
        ? String(form.get('provider'))
        : undefined,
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
        <p className="text-sm font-medium">{title}</p>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={nameLabel} htmlFor="account-name" required>
            <Input id="account-name" name="name" required maxLength={120} />
          </FormField>

          <FormField label={typeLabel} htmlFor="account-type" required>
            <Select id="account-type" name="type" defaultValue="CASH">
              <option value="CASH">CASH</option>
              <option value="BANK">BANK</option>
              <option value="MFS">MFS</option>
            </Select>
          </FormField>
        </div>

        <FormField label={openingLabel} htmlFor="account-opening">
          <MoneyInput
            id="account-opening"
            valueP={openingBalanceP}
            onValueChange={setOpeningBalanceP}
            className="max-w-48"
          />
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
