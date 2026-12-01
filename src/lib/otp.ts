import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

/**
 * Password recovery via emailed one-time code (plan §10.2).
 *
 * The code is stored only as a SHA-256 hash, is single-use, and expires
 * after 10 minutes. In development the code is logged to the console so the
 * flow can be tested without an SMTP provider.
 */

export const OTP_TTL_MINUTES = 10;
export const OTP_LENGTH = 6;

export interface OtpRecord {
  identifier: string;
  tokenHash: string;
  expires: Date;
}

/** Generate a numeric one-time code. */
export function generateOtp(): string {
  const max = 10 ** OTP_LENGTH;
  const value = randomBytes(4).readUInt32BE(0) % max;
  return String(value).padStart(OTP_LENGTH, '0');
}

/** Hash an OTP for storage. */
export function hashOtp(token: string): string {
  return createHash('sha256').update(`${token}:khatadesk`).digest('hex');
}

/** Build the stored record for an OTP. */
export function buildOtpRecord(
  identifier: string,
  token: string,
  now: Date = new Date(),
): OtpRecord {
  return {
    identifier: identifier.toLowerCase(),
    tokenHash: hashOtp(token),
    expires: new Date(now.getTime() + OTP_TTL_MINUTES * 60_000),
  };
}

/** True when the record has expired. */
export function isOtpExpired(record: OtpRecord, now: Date = new Date()): boolean {
  return record.expires.getTime() <= now.getTime();
}

/** Constant-time comparison of a submitted code against a stored hash. */
export function otpMatches(submitted: string, tokenHash: string): boolean {
  const candidate = Buffer.from(hashOtp(submitted));
  const expected = Buffer.from(tokenHash);
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}
