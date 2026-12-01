import NextAuth, { type NextAuthConfig } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import mongoose from 'mongoose';
import { MongoDBAdapter } from '@auth/mongodb-adapter';
import { MongoClient } from 'mongodb';
import bcrypt from 'argon2';
import { connectToDatabase } from '@/db/client';
import { UserModel } from '@/db/models/user.model';
import { z } from 'zod';
import type { Locale } from '@/types/domain';

/**
 * Auth.js configuration (plan D5).
 *
 * - Credentials provider with argon2id password hashing.
 * - JWT sessions, which Auth.js requires for a credentials-only setup.
 * - Password recovery uses an emailed OTP handled by our own server action
 *   (the `email` provider is wired for magic links when SMTP is configured).
 *
 * Revocation is still immediate: the session only carries the identity, and
 * every request re-resolves the membership and its status from the database.
 */

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
});

export const authConfig: NextAuthConfig = {
  adapter: MongoDBAdapter(async () => {
    await connectToDatabase();
    // `mongoose.connect()` resolves before the underlying driver client is
    // necessarily ready. The adapter issues its queries straight on that
    // client, so wait for the connection to be fully connected — otherwise
    // the first lookup buffers and times out.
    await mongoose.connection.asPromise();
    return mongoose.connection.getClient() as unknown as MongoClient;
  }),
  // The JWT strategy is required here: Auth.js rejects the database strategy
  // when credentials is the only provider (UnsupportedStrategy). Revocation
  // is still immediate because every request re-resolves the membership and
  // its status from the database — the session only carries the identity.
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(rawCredentials) {
        const parsed = credentialsSchema.safeParse(rawCredentials);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;

        // The model binds to mongoose's default connection. Without this the
        // query buffers against a connection that was never opened and times
        // out, because Auth.js calls `authorize` before anything else has
        // touched the database.
        await connectToDatabase();

        const user = await UserModel.findOne({
          email: email.toLowerCase(),
        }).lean();

        if (!user?.passwordHash) return null;

        // argon2 takes the digest first and the plaintext second.
        const valid = await bcrypt.verify(user.passwordHash, password);
        if (!valid) return null;

        return {
          id: String(user._id),
          email: user.email,
          name: user.name,
          locale: (user.locale as Locale) ?? 'bn',
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.locale = (user as { locale?: Locale }).locale ?? 'bn';
      }
      return token;
    },
    async session({ session, token, user }) {
      if (session.user) {
        session.user.id = (user?.id as string) ?? (token.id as string) ?? token.sub ?? '';
        session.user.locale =
          (token.locale as Locale) ??
          (user as { locale?: Locale } | undefined)?.locale ??
          'bn';
      }
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
