'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { signIn, signOut } from '@/lib/auth';
import { toErrorResult, ok, AppError } from '@/modules/common/errors';
import {
  clearVerificationTokens,
  findUserByEmail,
  findVerificationToken,
  replaceVerificationToken,
  setPasswordHash,
} from '@/db/repositories/user.repository';
import {
  RegisterInput,
  registerUserWithBusiness,
} from '@/modules/business/service';
import {
  buildOtpRecord,
  generateOtp,
  isOtpExpired,
  otpMatches,
} from '@/lib/otp';
import { sendPasswordResetCode } from '@/lib/email';
import { hashPassword } from '@/lib/password';
import { connectToDatabase } from '@/db/client';
import type { ActionResult } from '@/types/domain';

/**
 * Authentication server actions (plan §10.2).
 *
 * Every action returns a structured result rather than throwing, so the
 * client can render field errors without catching exceptions across the
 * server boundary.
 */

export async function registerAction(
  rawInput: unknown,
): Promise<ActionResult<{ email: string }>> {
  try {
    const parsed = RegisterInput.safeParse(rawInput);
    if (!parsed.success) {
      throw AppError.validation(
        'Please check the form and try again.',
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }

    const user = await registerUserWithBusiness(parsed.data);
    return ok({ email: user.email });
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function signInAction(
  rawInput: unknown,
): Promise<ActionResult<{ ok: true }>> {
  try {
    const parsed = z
      .object({
        email: z.string().trim().email(),
        password: z.string().min(1),
      })
      .safeParse(rawInput);

    if (!parsed.success) {
      throw AppError.validation('Enter your email and password.');
    }

    await signIn('credentials', {
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      redirectTo: '/dashboard',
    });

    return ok({ ok: true });
  } catch (error) {
    // Auth.js throws a redirect on success — let it through.
    if (isRedirect(error)) throw error;
    return toErrorResult(
      AppError.validation('Email or password is incorrect.'),
    );
  }
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: '/login' });
}

/**
 * Send a password recovery code.
 *
 * The response never reveals whether an email exists — that would leak
 * account information to an unauthenticated caller.
 */
export async function requestPasswordResetAction(
  rawInput: unknown,
): Promise<ActionResult<{ sent: true }>> {
  try {
    const parsed = z
      .object({ email: z.string().trim().email() })
      .safeParse(rawInput);

    if (!parsed.success) {
      throw AppError.validation('Enter your email address.');
    }

    await connectToDatabase();
    const email = parsed.data.email.toLowerCase();

    const user = await findUserByEmail(email);
    if (user) {
      const code = generateOtp();
      const record = buildOtpRecord(email, code);

      await replaceVerificationToken(
        record.identifier,
        record.tokenHash,
        record.expires,
      );

      await sendPasswordResetCode(email, code);
    }

    return ok({ sent: true });
  } catch (error) {
    return toErrorResult(error);
  }
}

/** Reset the password using a valid one-time code. */
export async function resetPasswordAction(
  rawInput: unknown,
): Promise<ActionResult<{ ok: true }>> {
  try {
    const parsed = z
      .object({
        email: z.string().trim().email(),
        code: z.string().trim().min(4).max(10),
        password: z.string().min(8).max(200),
      })
      .safeParse(rawInput);

    if (!parsed.success) {
      throw AppError.validation(
        'Please check the form and try again.',
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }

    await connectToDatabase();
    const email = parsed.data.email.toLowerCase();

    const record = await findVerificationToken(email);

    if (
      !record ||
      isOtpExpired(record) ||
      !otpMatches(parsed.data.code, record.tokenHash)
    ) {
      throw AppError.validation('The code is incorrect or has expired.');
    }

    const user = await findUserByEmail(email);
    if (!user) {
      throw AppError.validation('The code is incorrect or has expired.');
    }

    await setPasswordHash(
      String(user._id),
      await hashPassword(parsed.data.password),
    );

    await clearVerificationTokens(email);

    return ok({ ok: true });
  } catch (error) {
    return toErrorResult(error);
  }
}

/** Switch the active business (cookie only — the server re-resolves it). */
export async function switchBusinessAction(businessId: string): Promise<void> {
  await connectToDatabase();
  const { auth } = await import('@/lib/auth');
  const session = await auth();
  if (!session?.user?.id) {
    throw AppError.unauthenticated();
  }

  const { membershipRepository } = await import(
    '@/db/repositories/business.repository'
  );
  const memberships = await membershipRepository.listForUser(session.user.id);
  const allowed = memberships.some(
    (membership) => String(membership.businessId) === businessId,
  );

  if (!allowed) {
    throw AppError.forbidden('You do not have access to that business.');
  }

  const cookieStore = await cookies();
  cookieStore.set('kd_business', businessId, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });

  revalidatePath('/', 'layout');
}

/** Record the active branch for filtering. */
export async function switchBranchAction(branchId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set('kd_branch', branchId, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  revalidatePath('/', 'layout');
}

/** Persist the interface language. */
export async function setLocaleAction(locale: 'bn' | 'en'): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set('kd_locale', locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
  revalidatePath('/', 'layout');
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}
