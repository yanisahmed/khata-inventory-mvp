import { UserModel, type UserDoc } from '../models/user.model';
import { VerificationTokenModel } from '../models/auth.model';
import type { OtpRecord } from '@/lib/otp';
import type { Locale } from '@/types/domain';

/**
 * User and verification-token repository (plan §12).
 *
 * The Auth.js adapter models are owned here so the auth module never reaches
 * into a Mongoose model directly.
 */

/** A user by email. */
export async function findUserByEmail(email: string): Promise<UserDoc | null> {
  return UserModel.findOne({ email: email.toLowerCase() }).exec();
}

/** A user by id. */
export async function findUserById(userId: string): Promise<UserDoc | null> {
  return UserModel.findById(userId).exec();
}

/** Set a new password hash and mark the email as verified. */
export async function setPasswordHash(
  userId: string,
  passwordHash: string,
): Promise<void> {
  await UserModel.updateOne(
    { _id: userId },
    {
      $set: {
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    },
  );
}

/** Update a user's profile fields. */
export async function updateUserProfile(
  userId: string,
  update: { name?: string; locale?: Locale; imageUrl?: string },
): Promise<void> {
  const fields: Record<string, unknown> = {};

  if (update.name !== undefined) fields.name = update.name;
  if (update.locale !== undefined) fields.locale = update.locale;
  if (update.imageUrl !== undefined) fields.imageUrl = update.imageUrl;

  if (Object.keys(fields).length === 0) return;

  await UserModel.updateOne({ _id: userId }, { $set: fields });
}

/** Replace the pending verification tokens for an identifier. */
export async function replaceVerificationToken(
  identifier: string,
  tokenHash: string,
  expires: Date,
): Promise<void> {
  await VerificationTokenModel.deleteMany({ identifier }).exec();
  await VerificationTokenModel.create({ identifier, token: tokenHash, expires });
}

/**
 * The pending verification token for an identifier.
 *
 * The stored value is the SHA-256 hash of the code — the raw code is never
 * persisted (plan §15.1).
 */
export async function findVerificationToken(
  identifier: string,
): Promise<OtpRecord | null> {
  const record = await VerificationTokenModel.findOne({ identifier }).lean().exec();

  if (!record) return null;

  return {
    identifier: record.identifier,
    tokenHash: record.token,
    expires: record.expires,
  };
}

/** Delete every verification token for an identifier. */
export async function clearVerificationTokens(
  identifier: string,
): Promise<void> {
  await VerificationTokenModel.deleteMany({ identifier }).exec();
}
