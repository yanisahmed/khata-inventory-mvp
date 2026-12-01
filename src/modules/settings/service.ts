import { z } from 'zod';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  countBranches,
  findBranchByCode,
  findBusinessSettings,
  insertBranch,
  updateBusinessSettingsFields,
} from '@/db/repositories/business.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import type { AppContext } from '@/types/domain';

/**
 * Business and branch settings (plan §10.2, §8).
 *
 * The tax rate is stored in basis points, so 5% is 500 — a whole number with
 * no rounding at the checkout (plan D4).
 */

export const UpdateBusinessSettingsInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  type: z.enum(['RETAIL', 'WHOLESALE', 'DISTRIBUTION', 'SERVICE']).optional(),
  addressLine: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(254).optional(),
  /** The tax rate in percent — converted to basis points here. */
  taxRatePercent: z.number().min(0).max(100).optional(),
  taxInclusive: z.boolean().optional(),
  creditLimitEnabled: z.boolean().optional(),
  lowStockNotificationsEnabled: z.boolean().optional(),
});

export type UpdateBusinessSettingsInput = z.infer<
  typeof UpdateBusinessSettingsInput
>;

export const CreateBranchInput = z.object({
  name: z.string().trim().min(1, 'The branch name is required').max(120),
  code: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, 'Branch code may contain letters, digits and dashes'),
  addressLine: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
});

export type CreateBranchInput = z.infer<typeof CreateBranchInput>;

export interface BusinessSettings {
  id: string;
  name: string;
  type: 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTION' | 'SERVICE';
  addressLine?: string;
  city?: string;
  phone?: string;
  email?: string;
  taxRateBps: number;
  taxInclusive: boolean;
  creditLimitEnabled: boolean;
  lowStockNotificationsEnabled: boolean;
}

/** The settings of the active business. */
export async function getBusinessSettings(
  context: AppContext,
): Promise<BusinessSettings | null> {
  await connectToDatabase();

  const business = await findBusinessSettings(context);

  if (!business) return null;

  return {
    id: String(business._id),
    name: business.name,
    type: business.type,
    addressLine: business.addressLine,
    city: business.city,
    phone: business.phone,
    email: business.email,
    taxRateBps: business.taxRateBps,
    taxInclusive: business.taxInclusive,
    creditLimitEnabled: business.creditLimitEnabled,
    lowStockNotificationsEnabled: business.lowStockNotificationsEnabled,
  };
}

/**
 * Update the business settings.
 *
 * The tax rate is the one figure that changes how every sale is calculated,
 * so the change is recorded in the audit log with the old and new rate.
 */
export async function updateBusinessSettings(
  context: AppContext,
  rawInput: unknown,
): Promise<BusinessSettings> {
  await connectToDatabase();

  const parsed = UpdateBusinessSettingsInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The settings are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const existing = await findBusinessSettings(context);
  if (!existing) {
    throw AppError.notFound('Business not found.');
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name;
  if (input.type !== undefined) update.type = input.type;
  if (input.addressLine !== undefined) update.addressLine = input.addressLine;
  if (input.city !== undefined) update.city = input.city;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.email !== undefined) update.email = input.email;
  if (input.taxInclusive !== undefined) update.taxInclusive = input.taxInclusive;
  if (input.creditLimitEnabled !== undefined) {
    update.creditLimitEnabled = input.creditLimitEnabled;
  }
  if (input.lowStockNotificationsEnabled !== undefined) {
    update.lowStockNotificationsEnabled = input.lowStockNotificationsEnabled;
  }
  if (input.taxRatePercent !== undefined) {
    update.taxRateBps = Math.round(input.taxRatePercent * 100);
  }

  await withTx(async (session) => {
    await updateBusinessSettingsFields(context, update, { session });

    await recordAudit(
      context,
      {
        action: 'UPDATE',
        entityType: 'Business',
        entityId: context.businessId,
        summary: 'Business settings updated',
        before: {
          name: existing.name,
          taxRateBps: existing.taxRateBps,
          taxInclusive: existing.taxInclusive,
          creditLimitEnabled: existing.creditLimitEnabled,
        },
        after: update,
      },
      session,
    );
  });

  const updated = await getBusinessSettings(context);

  if (!updated) {
    throw AppError.notFound('Business not found.');
  }

  return updated;
}

/**
 * Create a branch.
 *
 * The first branch is the default one; every later branch is an addition to
 * the business.
 */
export async function createBranch(
  context: AppContext,
  rawInput: unknown,
): Promise<{ branchId: string; name: string; code: string }> {
  await connectToDatabase();

  const parsed = CreateBranchInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The branch details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;
  const code = input.code.toUpperCase();

  const existing = await findBranchByCode(context, code);

  if (existing) {
    throw AppError.conflict('A branch with this code already exists.');
  }

  const count = await countBranches(context);

  const branch = await insertBranch(context, {
    name: input.name,
    code,
    addressLine: input.addressLine,
    phone: input.phone,
    isDefault: count === 0,
  });

  await recordAudit(context, {
    action: 'CREATE',
    entityType: 'Branch',
    entityId: String(branch._id),
    summary: `Branch ${input.name} (${code}) created`,
    after: { name: input.name, code },
  });

  return { branchId: String(branch._id), name: branch.name, code: branch.code };
}
