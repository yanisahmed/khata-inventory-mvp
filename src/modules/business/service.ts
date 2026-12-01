import { z } from 'zod';
import { Types } from 'mongoose';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  findDefaultBranch,
  findOwnerMembership,
  findUserByEmail,
  insertBranch,
  insertBusiness,
  insertCashAccounts,
  insertMembership,
  insertUser,
  updateBusiness,
} from '@/db/repositories/provisioning.repository';
import { AppError } from '@/modules/common/errors';
import { hashPassword } from '@/lib/password';
import type { Locale } from '@/types/domain';

/**
 * Business provisioning (plan §10.2, §8).
 *
 * Creating a business, its default branch, the first cash account and the
 * owner membership all happen in one transaction — a half-created business
 * would leave the user unable to act.
 *
 * The writes live in `src/db/repositories/provisioning.repository.ts` so this
 * module never touches a Mongoose model directly (plan §12).
 */

export const RegisterInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  businessName: z.string().trim().min(2).max(120),
  businessType: z
    .enum(['RETAIL', 'WHOLESALE', 'DISTRIBUTION', 'SERVICE'])
    .default('RETAIL'),
  locale: z.enum(['bn', 'en']).default('bn'),
});

export type RegisterInput = z.infer<typeof RegisterInput>;

export const OnboardingInput = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessType: z
    .enum(['RETAIL', 'WHOLESALE', 'DISTRIBUTION', 'SERVICE'])
    .default('RETAIL'),
  addressLine: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  branchName: z.string().trim().min(1).max(120).default('Main'),
  branchCode: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9-]+$/, 'Branch code may contain letters, digits and dashes')
    .default('MAIN'),
  taxRateBps: z.number().int().min(0).max(10000).default(0),
  cashAccounts: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        type: z.enum(['CASH', 'BANK', 'MFS']),
        provider: z
          .enum(['BKASH', 'NAGAD', 'ROCKET', 'OTHER'])
          .optional(),
        openingBalanceP: z.number().int().min(0).default(0),
      }),
    )
    .max(10)
    .default([]),
});

export type OnboardingInput = z.infer<typeof OnboardingInput>;

export interface RegisteredUser {
  userId: string;
  email: string;
  name: string;
}

/**
 * Register a user and their first business in one transaction.
 */
export async function registerUserWithBusiness(
  input: RegisterInput,
): Promise<RegisteredUser> {
  await connectToDatabase();

  const email = input.email.toLowerCase();
  const passwordHash = await hashPassword(input.password);

  return withTx(async (session) => {
    const existing = await findUserByEmail(email, session);

    if (existing) {
      throw AppError.conflict('An account with this email already exists.');
    }

    const user = await insertUser(
      {
        email,
        name: input.name,
        passwordHash,
        locale: input.locale as Locale,
      },
      session,
    );

    const businessId = new Types.ObjectId();

    await insertBusiness(
      businessId,
      {
        name: input.businessName,
        type: input.businessType,
        taxRateBps: 0,
      },
      user._id,
      session,
    );

    await insertMembership(
      businessId,
      {
        userId: user._id,
        role: 'OWNER',
        branchIds: [],
        invitedBy: user._id,
      },
      session,
    );

    const branch = await insertBranch(
      businessId,
      { name: 'Main', code: 'MAIN', isDefault: true },
      user._id,
      session,
    );

    await insertCashAccounts(
      businessId,
      [
        {
          branchId: branch._id,
          name: 'Cash in Hand',
          type: 'CASH',
          openingBalanceP: 0,
        },
      ],
      user._id,
      session,
    );

    return {
      userId: String(user._id),
      email: user.email,
      name: user.name,
    };
  });
}

/**
 * Complete onboarding for a user who registered without a business.
 */
export async function completeOnboarding(
  userId: string,
  input: OnboardingInput,
): Promise<{ businessId: string; branchId: string }> {
  await connectToDatabase();

  const userObjectId = new Types.ObjectId(userId);

  return withTx(async (session) => {
    const membership = await findOwnerMembership(userObjectId, session);

    if (!membership) {
      throw AppError.forbidden('Only the owner can complete onboarding.');
    }

    const businessId = membership.businessId;

    await updateBusiness(
      businessId,
      {
        name: input.businessName,
        type: input.businessType,
        addressLine: input.addressLine,
        city: input.city,
        phone: input.phone,
        taxRateBps: input.taxRateBps,
      },
      session,
    );

    const existingBranch = await findDefaultBranch(businessId, session);

    const branch =
      existingBranch ??
      (await insertBranch(
        businessId,
        {
          name: input.branchName,
          code: input.branchCode.toUpperCase(),
          isDefault: true,
        },
        userObjectId,
        session,
      ));

    if (input.cashAccounts.length > 0) {
      await insertCashAccounts(
        businessId,
        input.cashAccounts.map((account) => ({
          branchId: branch._id,
          name: account.name,
          type: account.type,
          provider: account.provider,
          openingBalanceP: account.openingBalanceP,
        })),
        userObjectId,
        session,
      );
    }

    return {
      businessId: String(businessId),
      branchId: String(branch._id),
    };
  });
}
