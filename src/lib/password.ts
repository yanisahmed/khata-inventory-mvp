import bcrypt from 'argon2';

/**
 * Password hashing (plan §15.1).
 *
 * argon2id with tuned parameters. The hash encodes its own parameters, so
 * these can be raised later without invalidating existing hashes.
 */
const ARGON_OPTIONS = {
  type: 2, // argon2id
  memoryCost: 19_456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  try {
    // argon2 takes the digest first and the plaintext second.
    return await bcrypt.verify(hash, password);
  } catch {
    return false;
  }
}
