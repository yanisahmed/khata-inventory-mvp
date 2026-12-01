import { Types, type QueryFilter } from 'mongoose';
import { ScopedRepository, branchFilter, type RepoOptions } from './base.repository';
import { BusinessModel, type BusinessDoc } from '../models/business.model';
import { BranchModel, type BranchDoc } from '../models/branch.model';
import { MembershipModel, type MembershipDoc } from '../models/membership.model';
import { CashAccountModel, type CashAccountDoc } from '../models/cash-account.model';
import { UserModel } from '../models/user.model';
import type { AppContext, Role } from '@/types/domain';

/**
 * Business, branch, membership and cash-account repositories.
 * These own the tenancy boundary itself.
 */

export class BusinessRepository extends ScopedRepository<BusinessDoc> {
  constructor() {
    super(BusinessModel as never);
  }

  async findByName(
    context: AppContext,
    name: string,
    options: RepoOptions = {},
  ): Promise<BusinessDoc | null> {
    return BusinessModel.findOne({
      ...this.softDeleteFilter(context, options),
      name,
    } as QueryFilter<BusinessDoc>)
      .session(options.session ?? null)
      .exec();
  }

  async listForUser(
    userId: string,
    options: RepoOptions = {},
  ): Promise<Array<BusinessDoc & { role: Role }>> {
    const memberships = await MembershipModel.find({
      userId: new Types.ObjectId(userId),
      status: 'ACTIVE',
      deletedAt: null,
    })
      .session(options.session ?? null)
      .lean()
      .exec();

    if (memberships.length === 0) return [];

    const businesses = await BusinessModel.find({
      _id: { $in: memberships.map((m) => m.businessId) },
      deletedAt: null,
    })
      .session(options.session ?? null)
      .lean()
      .exec();

    const roleByBusiness = new Map(
      memberships.map((m) => [String(m.businessId), m.role as Role]),
    );

    return (businesses as unknown as Array<BusinessDoc & { role: Role }>).map(
      (business) => ({
        ...business,
        role: roleByBusiness.get(String(business._id)) ?? 'CASHIER',
      }),
    );
  }
}

export class BranchRepository extends ScopedRepository<BranchDoc> {
  constructor() {
    super(BranchModel as never);
  }

  async list(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<BranchDoc[]> {
    return BranchModel.find(this.softDeleteFilter(context, options) as QueryFilter<BranchDoc>)
      .session(options.session ?? null)
      .sort({ isDefault: -1, name: 1 })
      .lean()
      .exec() as unknown as Promise<BranchDoc[]>;
  }

  async findByCode(
    context: AppContext,
    code: string,
    options: RepoOptions = {},
  ): Promise<BranchDoc | null> {
    return BranchModel.findOne({
      ...this.softDeleteFilter(context, options),
      code: code.toUpperCase(),
    } as QueryFilter<BranchDoc>)
      .session(options.session ?? null)
      .exec();
  }

  async findDefault(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<BranchDoc | null> {
    return BranchModel.findOne({
      ...this.softDeleteFilter(context, options),
      isDefault: true,
    } as QueryFilter<BranchDoc>)
      .session(options.session ?? null)
      .exec();
  }

  /** True when the branch belongs to the business and is within the user's scope. */
  async isAccessible(
    context: AppContext,
    branchId: string,
    options: RepoOptions = {},
  ): Promise<boolean> {
    const branch = await this.findById(context, branchId, options);
    if (!branch) return false;
    if (context.role === 'OWNER' || context.role === 'MANAGER') return true;
    return context.branchIds.some((id) => String(id) === String(branch._id));
  }
}

export class MembershipRepository extends ScopedRepository<MembershipDoc> {
  constructor() {
    super(MembershipModel as never);
  }

  async findForUserAndBusiness(
    userId: string,
    businessId: string,
    options: RepoOptions = {},
  ): Promise<MembershipDoc | null> {
    return MembershipModel.findOne({
      userId: new Types.ObjectId(userId),
      businessId: new Types.ObjectId(businessId),
      deletedAt: null,
    })
      .session(options.session ?? null)
      .exec();
  }

  async listForBusiness(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<MembershipDoc[]> {
    return MembershipModel.find({
      businessId: new Types.ObjectId(context.businessId),
      deletedAt: null,
    })
      .session(options.session ?? null)
      .sort({ createdAt: 1 })
      .lean()
      .exec() as unknown as Promise<MembershipDoc[]>;
  }

  /**
   * Every active membership a user holds.
   *
   * Used to resolve which businesses a signed-in user may act in — the
   * business id always comes from this lookup, never from client input.
   */
  async listForUser(
    userId: string,
    options: RepoOptions = {},
  ): Promise<MembershipDoc[]> {
    return MembershipModel.find({
      userId: new Types.ObjectId(userId),
      status: 'ACTIVE',
      deletedAt: null,
    })
      .session(options.session ?? null)
      .sort({ createdAt: 1 })
      .lean()
      .exec() as unknown as Promise<MembershipDoc[]>;
  }
}

export class CashAccountRepository extends ScopedRepository<CashAccountDoc> {
  constructor() {
    super(CashAccountModel as never);
  }

  async list(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<CashAccountDoc[]> {
    const filter = {
      ...this.softDeleteFilter(context, options),
      isActive: true,
      // Business-level accounts (branchId === null) are visible to everyone.
      $or: [{ branchId: null }, branchFilter(context)],
    } as QueryFilter<CashAccountDoc>;

    return CashAccountModel.find(filter)
      .session(options.session ?? null)
      .sort({ type: 1, name: 1 })
      .lean()
      .exec() as unknown as Promise<CashAccountDoc[]>;
  }

  /** The account belongs to the business and is usable in this context. */
  async isAccessible(
    context: AppContext,
    cashAccountId: string,
    options: RepoOptions = {},
  ): Promise<boolean> {
    const account = await this.findById(context, cashAccountId, options);
    if (!account) return false;
    if (!account.branchId) return true;
    if (context.role === 'OWNER' || context.role === 'MANAGER') return true;
    return context.branchIds.some((id) => String(id) === String(account.branchId));
  }
}

export const businessRepository = new BusinessRepository();
export const branchRepository = new BranchRepository();
export const membershipRepository = new MembershipRepository();
export const cashAccountRepository = new CashAccountRepository();

/**
 * The business settings document.
 *
 * The business IS the tenant, so this lookup is by the context's business id
 * rather than by a filter the caller could influence.
 */
export async function findBusinessSettings(
  context: AppContext,
  options: RepoOptions = {},
): Promise<BusinessDoc | null> {
  return BusinessModel.findById(context.businessId)
    .session(options.session ?? null)
    .lean()
    .exec() as unknown as Promise<BusinessDoc | null>;
}

/** Update the settings of the business. */
export async function updateBusinessSettingsFields(
  context: AppContext,
  update: Record<string, unknown>,
  options: RepoOptions = {},
): Promise<void> {
  await BusinessModel.updateOne(
    { _id: new Types.ObjectId(context.businessId) },
    { $set: update },
    { session: options.session },
  );
}

/** A branch by its code within the business. */
export async function findBranchByCode(
  context: AppContext,
  code: string,
  options: RepoOptions = {},
): Promise<BranchDoc | null> {
  return BranchModel.findOne({
    ...branchScope(context, options),
    code: code.toUpperCase(),
  } as QueryFilter<BranchDoc>)
    .session(options.session ?? null)
    .lean()
    .exec() as unknown as Promise<BranchDoc | null>;
}

/** The number of branches in the business. */
export async function countBranches(
  context: AppContext,
  options: RepoOptions = {},
): Promise<number> {
  return BranchModel.countDocuments(branchScope(context, options) as QueryFilter<BranchDoc>)
    .session(options.session ?? null)
    .exec();
}

/** Insert a branch. */
export async function insertBranch(
  context: AppContext,
  input: {
    name: string;
    code: string;
    addressLine?: string;
    phone?: string;
    isDefault: boolean;
  },
  options: RepoOptions = {},
): Promise<BranchDoc> {
  const [branch] = await BranchModel.create(
    [
      {
        name: input.name,
        code: input.code,
        addressLine: input.addressLine,
        phone: input.phone,
        isDefault: input.isDefault,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    options.session ? { session: options.session } : undefined,
  );

  return branch;
}

/** Update the mutable fields of a membership. */
export async function updateMembershipFields(
  context: AppContext,
  membershipId: string,
  update: Record<string, unknown>,
): Promise<void> {
  await MembershipModel.updateOne(
    {
      _id: new Types.ObjectId(membershipId),
      businessId: new Types.ObjectId(context.businessId),
    },
    { $set: update },
  );
}

/** The users referenced by a set of memberships, for display. */
export async function findUsersByIds(
  userIds: string[],
  options: RepoOptions = {},
): Promise<Array<{ _id: Types.ObjectId; name: string; email: string }>> {
  if (userIds.length === 0) return [];
  return UserModel.find({
    _id: { $in: userIds.map((id) => new Types.ObjectId(id)) },
  })
    .select('_id name email')
    .session(options.session ?? null)
    .lean()
    .exec() as unknown as Promise<
    Array<{ _id: Types.ObjectId; name: string; email: string }>
  >;
}

/** The scoping filter for branch queries. */
function branchScope(
  context: AppContext,
  options: RepoOptions = {},
): QueryFilter<BranchDoc> {
  const filter: Record<string, unknown> = {
    businessId: new Types.ObjectId(context.businessId),
  };

  if (!options.includeDeleted) {
    filter.deletedAt = null;
  }

  return filter as QueryFilter<BranchDoc>;
}
