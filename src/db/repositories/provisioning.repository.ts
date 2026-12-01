import { Types, type ClientSession } from 'mongoose';
import { BusinessModel, type BusinessDoc } from '../models/business.model';
import { BranchModel, type BranchDoc } from '../models/branch.model';
import { CashAccountModel } from '../models/cash-account.model';
import { MembershipModel } from '../models/membership.model';
import { UserModel, type UserDoc } from '../models/user.model';
import type { AppContext, BusinessType, Locale, Role } from '@/types/domain';

/**
 * Business provisioning repository (plan §12).
 *
 * Registration and onboarding create several documents that must all succeed
 * together, so the writes live here and are called inside one transaction.
 */

export interface NewBusinessInput {
  name: string;
  type: BusinessType;
  addressLine?: string;
  city?: string;
  phone?: string;
  taxRateBps: number;
}

export interface NewBranchInput {
  name: string;
  code: string;
  isDefault: boolean;
}

export interface NewCashAccountInput {
  branchId: Types.ObjectId;
  name: string;
  type: 'CASH' | 'BANK' | 'MFS';
  provider?: 'BKASH' | 'NAGAD' | 'ROCKET' | 'OTHER';
  openingBalanceP: number;
}

export interface NewMembershipInput {
  userId: Types.ObjectId;
  role: Role;
  branchIds: Types.ObjectId[];
  invitedBy: Types.ObjectId;
}

/** Find a user by email. */
export async function findUserByEmail(
  email: string,
  session?: ClientSession,
): Promise<UserDoc | null> {
  return UserModel.findOne({ email: email.toLowerCase() })
    .session(session ?? null)
    .exec();
}

/** Create a user. */
export async function insertUser(
  input: {
    email: string;
    name: string;
    passwordHash: string;
    locale: Locale;
  },
  session: ClientSession,
): Promise<UserDoc> {
  const [user] = await UserModel.create(
    [
      {
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash: input.passwordHash,
        locale: input.locale,
        emailVerifiedAt: null,
      },
    ],
    { session },
  );

  return user;
}

/** Create a business with an explicit id. */
export async function insertBusiness(
  businessId: Types.ObjectId,
  input: NewBusinessInput,
  createdBy: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  await BusinessModel.create(
    [
      {
        _id: businessId,
        name: input.name,
        type: input.type,
        currency: 'BDT',
        addressLine: input.addressLine,
        city: input.city,
        phone: input.phone,
        taxRateBps: input.taxRateBps,
        taxInclusive: false,
        fiscalYearStartMonth: 1,
        creditLimitEnabled: true,
        lowStockNotificationsEnabled: true,
        businessId,
        createdBy,
        deletedAt: null,
      },
    ],
    { session },
  );
}

/** Update the mutable business profile fields. */
export async function updateBusiness(
  businessId: Types.ObjectId,
  input: Partial<NewBusinessInput>,
  session: ClientSession,
): Promise<void> {
  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name;
  if (input.type !== undefined) update.type = input.type;
  if (input.addressLine !== undefined) update.addressLine = input.addressLine;
  if (input.city !== undefined) update.city = input.city;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.taxRateBps !== undefined) update.taxRateBps = input.taxRateBps;

  if (Object.keys(update).length === 0) return;

  await BusinessModel.updateOne({ _id: businessId }, { $set: update }, { session });
}

/** Create a branch. */
export async function insertBranch(
  businessId: Types.ObjectId,
  input: NewBranchInput,
  createdBy: Types.ObjectId,
  session: ClientSession,
): Promise<BranchDoc> {
  const [branch] = await BranchModel.create(
    [
      {
        name: input.name,
        code: input.code.toUpperCase(),
        isDefault: input.isDefault,
        businessId,
        createdBy,
        deletedAt: null,
      },
    ],
    { session },
  );

  return branch;
}

/** The default branch of a business. */
export async function findDefaultBranch(
  businessId: Types.ObjectId,
  session?: ClientSession,
): Promise<BranchDoc | null> {
  return BranchModel.findOne({ businessId, isDefault: true })
    .session(session ?? null)
    .exec();
}

/** Create the cash accounts for a business. */
export async function insertCashAccounts(
  businessId: Types.ObjectId,
  accounts: NewCashAccountInput[],
  createdBy: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  if (accounts.length === 0) return;

  await CashAccountModel.create(
    accounts.map((account) => ({
      branchId: account.branchId,
      name: account.name,
      type: account.type,
      provider: account.provider,
      balanceP: account.openingBalanceP,
      openingBalanceP: account.openingBalanceP,
      isActive: true,
      businessId,
      createdBy,
      deletedAt: null,
    })),
    { session },
  );
}

/** Create a membership. */
export async function insertMembership(
  businessId: Types.ObjectId,
  input: NewMembershipInput,
  session: ClientSession,
): Promise<void> {
  await MembershipModel.create(
    [
      {
        userId: input.userId,
        role: input.role,
        status: 'ACTIVE',
        branchIds: input.branchIds,
        invitedBy: input.invitedBy,
        joinedAt: new Date(),
        businessId,
        createdBy: input.invitedBy,
        deletedAt: null,
      },
    ],
    { session },
  );
}

/** The owner's membership for a user. */
export async function findOwnerMembership(
  userId: Types.ObjectId,
  session?: ClientSession,
): Promise<{ businessId: Types.ObjectId } | null> {
  return MembershipModel.findOne({ userId, role: 'OWNER' })
    .session(session ?? null)
    .lean()
    .exec();
}

/** A business by id. */
export async function findBusiness(
  businessId: Types.ObjectId,
  session?: ClientSession,
): Promise<BusinessDoc | null> {
  return BusinessModel.findById(businessId)
    .session(session ?? null)
    .exec();
}

/** A user by id. */
export async function findUserById(
  userId: string,
  session?: ClientSession,
): Promise<UserDoc | null> {
  return UserModel.findById(userId).session(session ?? null).exec();
}

/** Update a user's profile fields. */
export async function updateUser(
  userId: string,
  update: Record<string, unknown>,
  session?: ClientSession,
): Promise<void> {
  await UserModel.updateOne({ _id: userId }, { $set: update }, { session });
}

/** The context for a business — used by the session resolver. */
export async function resolveBusinessContext(
  businessId: string,
): Promise<{ businessId: string } | null> {
  const business = await findBusiness(new Types.ObjectId(businessId));
  return business ? { businessId } : null;
}

export type { AppContext };
