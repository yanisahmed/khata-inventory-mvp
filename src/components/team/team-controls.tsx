'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form';
import {
  changeMemberRoleAction,
  inviteTeamMemberAction,
  setMemberStatusAction,
} from '@/modules/team/actions';
import { useRouter } from 'next/navigation';

/**
 * Team member management (plan §5.2, screen 23).
 *
 * The role drives the permission set, so changing it is a deliberate act —
 * the form names the role it is changing to.
 */
export interface TeamBranch {
  id: string;
  name: string;
}

const ROLES = [
  { value: 'OWNER', label: 'Owner' },
  { value: 'MANAGER', label: 'Manager' },
  { value: 'CASHIER', label: 'Cashier' },
  { value: 'INVENTORY', label: 'Inventory staff' },
];

export function InviteMemberButton({
  label,
  branches,
}: {
  label: string;
  branches: TeamBranch[];
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [role, setRole] = React.useState('CASHIER');
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await inviteTeamMemberAction({
      name: String(form.get('name') ?? ''),
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      role,
      branchIds: form
        .getAll('branchIds')
        .map((value) => String(value))
        .filter((value) => value !== ''),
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
        <FormField label="নাম" htmlFor="member-name" required>
          <Input id="member-name" name="name" required maxLength={120} />
        </FormField>

        <FormField label="ইমেইল" htmlFor="member-email" required>
          <Input id="member-email" name="email" type="email" required maxLength={254} />
        </FormField>

        <FormField
          label="পাসওয়ার্ড"
          htmlFor="member-password"
          hint="কমপক্ষে ৮ অক্ষর — সদস্য পরে পরিবর্তন করতে পারবেন"
          required
        >
          <Input
            id="member-password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={200}
          />
        </FormField>

        <FormField label="দায়িত্ব" htmlFor="member-role" required>
          <Select
            id="member-role"
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            {ROLES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>

        {branches.length > 0 ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-medium">শাখা</legend>
            {branches.map((branch) => (
              <label key={branch.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="branchIds"
                  value={branch.id}
                  className="h-4 w-4 rounded border-border"
                />
                {branch.name}
              </label>
            ))}
          </fieldset>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? '…' : 'আমন্ত্রণ'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            বাতিল
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Change one member's role. */
export function ChangeRoleButton({
  membershipId,
  currentRole,
  label,
  saveLabel,
  cancelLabel,
}: {
  membershipId: string;
  currentRole: string;
  label: string;
  saveLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [role, setRole] = React.useState(currentRole);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const result = await changeMemberRoleAction({ membershipId, role });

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
        <FormField label={label} htmlFor={`role-${membershipId}`} required>
          <Select
            id={`role-${membershipId}`}
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            {ROLES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? '…' : saveLabel}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)}>
            {cancelLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Suspend or restore one member. */
export function MemberStatusButton({
  membershipId,
  isSuspended,
  suspendLabel,
  restoreLabel,
  error: errorLabel,
}: {
  membershipId: string;
  isSuspended: boolean;
  suspendLabel: string;
  restoreLabel: string;
  error: string;
}) {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const router = useRouter();

  async function handleClick() {
    setPending(true);
    setError(null);

    const result = await setMemberStatusAction({
      membershipId,
      status: isSuspended ? 'ACTIVE' : 'SUSPENDED',
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    router.refresh();
  }

  return (
    <span className="flex flex-col gap-1">
      <Button
        size="sm"
        variant="ghost"
        onClick={handleClick}
        disabled={pending}
      >
        {pending ? '…' : isSuspended ? restoreLabel : suspendLabel}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {errorLabel}: {error}
        </span>
      ) : null}
    </span>
  );
}
