import { Schema, model, models } from 'mongoose';

/**
 * Auth.js (NextAuth v5) database adapter models.
 * Database-backed sessions so revocation is immediate (plan D5).
 */

export interface AccountDoc {
  userId: string;
  type: string;
  provider: string;
  providerAccountId: string;
  refresh_token?: string;
  access_token?: string;
  expires_at?: number;
  token_type?: string;
  scope?: string;
  id_token?: string;
  session_state?: string;
}

export interface SessionDoc {
  sessionToken: string;
  userId: string;
  expires: Date;
}

export interface VerificationTokenDoc {
  identifier: string;
  token: string;
  expires: Date;
}

const accountSchema = new Schema<AccountDoc>(
  {
    userId: { type: String, required: true, index: true },
    type: { type: String, required: true },
    provider: { type: String, required: true },
    providerAccountId: { type: String, required: true },
    refresh_token: String,
    access_token: String,
    expires_at: Number,
    token_type: String,
    scope: String,
    id_token: String,
    session_state: String,
  },
  { timestamps: false, collection: 'accounts' },
);
accountSchema.index({ provider: 1, providerAccountId: 1 }, { unique: true });

const sessionSchema = new Schema<SessionDoc>(
  {
    sessionToken: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    expires: { type: Date, required: true },
  },
  { timestamps: false, collection: 'sessions' },
);

const verificationTokenSchema = new Schema<VerificationTokenDoc>(
  {
    identifier: { type: String, required: true },
    token: { type: String, required: true },
    expires: { type: Date, required: true },
  },
  { timestamps: false, collection: 'verification_tokens' },
);
verificationTokenSchema.index({ identifier: 1, token: 1 }, { unique: true });

export const AccountModel = models.Account ?? model('Account', accountSchema);
export const SessionModel = models.Session ?? model('Session', sessionSchema);
export const VerificationTokenModel =
  models.VerificationToken ??
  model('VerificationToken', verificationTokenSchema);
