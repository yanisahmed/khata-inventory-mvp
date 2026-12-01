import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/password';

/**
 * Password hashing (plan §15.1).
 *
 * argon2 takes the digest first and the plaintext second. Getting that order
 * wrong fails silently — `verifyPassword` swallows the error and returns
 * false — so sign-in simply never works. These tests pin the round trip.
 */

describe('password hashing', () => {
  it('verifies a password against its own hash', async () => {
    const hash = await hashPassword('KhataDemo123!');

    await expect(verifyPassword('KhataDemo123!', hash)).resolves.toBe(true);
  });

  it('rejects the wrong password', async () => {
    const hash = await hashPassword('KhataDemo123!');

    await expect(verifyPassword('WrongPassword1!', hash)).resolves.toBe(false);
  });

  it('produces an argon2id PHC string', async () => {
    const hash = await hashPassword('KhataDemo123!');

    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('salts each hash, so equal passwords differ', async () => {
    const a = await hashPassword('KhataDemo123!');
    const b = await hashPassword('KhataDemo123!');

    expect(a).not.toBe(b);
    await expect(verifyPassword('KhataDemo123!', a)).resolves.toBe(true);
    await expect(verifyPassword('KhataDemo123!', b)).resolves.toBe(true);
  });

  it('returns false rather than throwing for a malformed hash', async () => {
    await expect(verifyPassword('anything', 'not-a-hash')).resolves.toBe(false);
  });
});
