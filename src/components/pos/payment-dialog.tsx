'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Input, Select } from '@/components/ui/form';
import { MoneyText } from '@/components/shared/display';
import type { PosCashAccount, PosCustomer } from '@/modules/pos/catalogue';
import type { Locale, MfsProvider, PaymentMethod } from '@/types/domain';

/**
 * POS payment dialog (plan §5.2, US-01, US-02, US-03, M9, M10).
 *
 * Supports:
 *  - a single payment (cash / bank / MFS),
 *  - split payments across methods and accounts,
 *  - a partial payment that leaves the remainder as a khata receivable,
 *    which requires selecting a customer.
 */

export interface PaymentDraft {
  method: PaymentMethod;
  provider?: MfsProvider;
  cashAccountId: string;
  /** Amount in poisha. */
  amountP: number;
  referenceNo?: string;
}

export interface PaymentDialogProps {
  open: boolean;
  totalP: number;
  accounts: PosCashAccount[];
  customers: PosCustomer[];
  locale: Locale;
  creditLimitEnabled: boolean;
  labels: {
    title: string;
    method: string;
    account: string;
    amount: string;
    reference: string;
    addPayment: string;
    creditSale: string;
    selectCustomer: string;
    dueDate: string;
    downPayment: string;
    amountDue: string;
    confirm: string;
    cancel: string;
    cash: string;
    bank: string;
    mfs: string;
    creditLimitWarning: string;
    splitPayment: string;
    balanceToPay: string;
    overpaid: string;
    total: string;
  };
  onConfirm: (input: {
    payments: PaymentDraft[];
    customerId: string | null;
    dueDate: string | null;
  }) => void;
  onClose: () => void;
}

export function PaymentDialog({
  open,
  totalP,
  accounts,
  customers,
  locale,
  creditLimitEnabled,
  labels,
  onConfirm,
  onClose,
}: PaymentDialogProps) {
  const defaultAccount =
    accounts.find((account) => account.type === 'CASH') ?? accounts[0];

  const [payments, setPayments] = React.useState<PaymentDraft[]>([]);
  const [method, setMethod] = React.useState<PaymentMethod>('CASH');
  const [provider, setProvider] = React.useState<MfsProvider | undefined>();
  const [accountId, setAccountId] = React.useState<string>(
    defaultAccount?.id ?? '',
  );
  const [amountText, setAmountText] = React.useState(
    (totalP / 100).toFixed(2),
  );
  const [referenceNo, setReferenceNo] = React.useState('');
  const [customerId, setCustomerId] = React.useState<string>('');
  const [dueDate, setDueDate] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  // The dialog is remounted by the parent (via a `key`) each time it opens,
  // so the initial state above is the state of a fresh attempt — a previous
  // payment never leaks into the next sale.

  if (!open) return null;

  const paidP = payments.reduce((sum, payment) => sum + payment.amountP, 0);
  const dueP = Math.max(0, totalP - paidP);
  const overpaidP = Math.max(0, paidP - totalP);
  const selectedCustomer = customers.find(
    (customer) => customer.id === customerId,
  );

  const creditLimitExceeded =
    creditLimitEnabled &&
    selectedCustomer?.creditLimitP != null &&
    selectedCustomer.balanceP + dueP > selectedCustomer.creditLimitP;

  const accountsForMethod = accounts.filter(
    (account) => account.type === method,
  );

  function handleMethodChange(next: PaymentMethod) {
    setMethod(next);
    setProvider(undefined);
    const matching = accounts.find((account) => account.type === next);
    setAccountId(matching?.id ?? accounts[0]?.id ?? '');
  }

  function addPayment() {
    const parsed = Number.parseFloat(amountText);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError(labels.amount);
      return;
    }

    const amountP = Math.round(parsed * 100);
    if (!accountId) {
      setError(labels.account);
      return;
    }

    setError(null);
    setPayments((current) => [
      ...current,
      { method, provider, cashAccountId: accountId, amountP, referenceNo },
    ]);
    setReferenceNo('');
    setAmountText((Math.max(0, totalP - paidP - amountP) / 100).toFixed(2));
  }

  function handleConfirm() {
    if (payments.length === 0) {
      setError(labels.amount);
      return;
    }
    if (overpaidP > 0) {
      setError(labels.overpaid);
      return;
    }
    if (dueP > 0 && !customerId) {
      setError(labels.selectCustomer);
      return;
    }

    onConfirm({
      payments,
      customerId: dueP > 0 ? customerId : null,
      dueDate: dueP > 0 && dueDate ? dueDate : null,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={labels.title}
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-[var(--radius)] border border-border bg-background p-4 shadow-xl sm:rounded-[var(--radius)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{labels.title}</h2>
          <Badge variant="primary" className="tnum">
            <MoneyText poisha={totalP} locale={locale} />
          </Badge>
        </div>

        {payments.length > 0 ? (
          <ul className="space-y-1 rounded-[var(--radius)] border border-border bg-surface p-2 text-sm">
            {payments.map((payment, index) => (
              <li
                key={`${payment.method}-${payment.cashAccountId}-${index}`}
                className="flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {payment.method === 'CASH'
                    ? labels.cash
                    : payment.method === 'BANK'
                      ? labels.bank
                      : labels.mfs}
                  {payment.referenceNo ? ` · ${payment.referenceNo}` : ''}
                </span>
                <span className="flex items-center gap-2">
                  <span className="tnum">
                    <MoneyText poisha={payment.amountP} locale={locale} />
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1.5 text-xs"
                    onClick={() =>
                      setPayments((current) =>
                        current.filter((_, position) => position !== index),
                      )
                    }
                  >
                    ✕
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{labels.method}</span>
            <Select
              value={method}
              onChange={(event) =>
                handleMethodChange(event.target.value as PaymentMethod)
              }
            >
              <option value="CASH">{labels.cash}</option>
              <option value="BANK">{labels.bank}</option>
              <option value="MFS">{labels.mfs}</option>
            </Select>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{labels.account}</span>
            <Select
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {(accountsForMethod.length > 0
                ? accountsForMethod
                : accounts
              ).map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </label>

          {method === 'MFS' ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{labels.method}</span>
              <Select
                value={provider ?? ''}
                onChange={(event) =>
                  setProvider(
                    event.target.value
                      ? (event.target.value as MfsProvider)
                      : undefined,
                  )
                }
              >
                <option value="">—</option>
                <option value="BKASH">bKash</option>
                <option value="NAGAD">Nagad</option>
                <option value="ROCKET">Rocket</option>
                <option value="OTHER">Other</option>
              </Select>
            </label>
          ) : null}

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{labels.amount}</span>
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{labels.reference}</span>
            <Input
              value={referenceNo}
              maxLength={64}
              onChange={(event) => setReferenceNo(event.target.value)}
            />
          </label>
        </div>

        <Button variant="outline" onClick={addPayment}>
          {labels.addPayment}
        </Button>

        <dl className="space-y-1 rounded-[var(--radius)] border border-border bg-surface p-3 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-muted">{labels.total}</dt>
            <dd className="tnum">
              <MoneyText poisha={totalP} locale={locale} />
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted">{labels.downPayment}</dt>
            <dd className="tnum">
              <MoneyText poisha={paidP} locale={locale} />
            </dd>
          </div>
          <div className="flex items-center justify-between font-semibold">
            <dt>{labels.amountDue}</dt>
            <dd className="tnum text-primary">
              <MoneyText poisha={dueP} locale={locale} />
            </dd>
          </div>
        </dl>

        {dueP > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{labels.selectCustomer}</span>
              <Select
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
              >
                <option value="">—</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                    {customer.phone ? ` · ${customer.phone}` : ''}
                  </option>
                ))}
              </Select>
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{labels.dueDate}</span>
              <Input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </label>
          </div>
        ) : null}

        {creditLimitExceeded ? (
          <Alert variant="warning">
            <AlertTitle>{labels.creditLimitWarning}</AlertTitle>
            <AlertDescription>
              <span className="tnum">
                <MoneyText
                  poisha={selectedCustomer?.balanceP ?? 0}
                  locale={locale}
                />{' '}
                +{' '}
                <MoneyText poisha={dueP} locale={locale} />
              </span>
            </AlertDescription>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            {labels.cancel}
          </Button>
          <Button onClick={handleConfirm}>
            {labels.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}
