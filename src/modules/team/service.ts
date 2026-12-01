import { z } from 'zod';
import { Types } from 'mongoose';
import { connectToDatabase } from '@/db/client';
import { withTx } from '@/db/transaction';
import {
  membershipRepository,
  branchRepository,
} from '@/db/repositories/business.repository';
import { recordAudit } from '@/modules/audit/service';
import { AppError } from '@/modules/common/errors';
import { hashPassword } from '@/lib/password';
import { insertUser, findUserByEmail, insertMembership } from '@/db/repositories/provisioning.repository';
import { findUsersByIds, updateMembershipFields } from '@/db/repositories/business.repository';
import { ALL_ROLES } from '@/modules/auth/permissions';
import type { AppContext, Role } from '@/types/domain';

/**
 * Team management (plan §10.2, §13).
 *
 * A role is a permission set — changing a role changes what the member can
 * do, so the change is recorded in the audit log. The owner cannot demote
 * themselves, which would leave the business without an owner.
 */

export const InviteMemberInput = z.object({
  name: z.string().trim().min(1, 'The name is required').max(120),
  email: z.string().trim().email().max(254),
  /** A temporary password — the member can change it after signing in. */
  password: z.string().min(8).max(200),
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER', 'INVENTORY']),
  /** The branches this member may act in. Empty means every branch. */
  branchIds: z.array(z.string().min(1)).max(50).default([]),
});

export type InviteMemberInput = z.infer<typeof InviteMemberInput>;

export const ChangeRoleInput = z.object({
  membershipId: z.string().min(1),
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER', 'INVENTORY']),
});

export type ChangeRoleInput = z.infer<typeof ChangeRoleInput>;

export const SetMemberStatusInput = z.object({
  membershipId: z.string().min(1),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

export type SetMemberStatusInput = z.infer<typeof SetMemberStatusInput>;

export interface TeamMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED';
  branchIds: string[];
  joinedAt: Date | null;
}

/**
 * The members of the business.
 *
 * The user details are joined onto the membership so the team list shows who
 * each membership belongs to.
 */
export async function listTeamMembers(
  context: AppContext,
): Promise<TeamMember[]> {
  await connectToDatabase();

  const memberships = await membershipRepository.listForBusiness(context);

  if (memberships.length === 0) return [];

  const users = await findUsersByIds(
    memberships.map((membership) => String(membership.userId)),
  );

  const userById = new Map(users.map((user) => [String(user._id), user]));

  return memberships.map((membership) => {
    const user = userById.get(String(membership.userId));

    return {
      membershipId: String(membership._id),
      userId: String(membership.userId),
      name: user?.name ?? '—',
      email: user?.email ?? '—',
      role: membership.role as Role,
      status: membership.status,
      branchIds: (membership.branchIds ?? []).map((id) => String(id)),
      joinedAt: membership.joinedAt,
    };
  });
}

/**
 * Invite a member to the business.
 *
 * The user and the membership are created in one transaction, so a member is
 * never left without access to the business they were invited to.
 */
export async function inviteTeamMember(
  context: AppContext,
  rawInput: unknown,
): Promise<{ membershipId: string; email: string }> {
  await connectToDatabase();

  const parsed = InviteMemberInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The member details are not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;
  const email = input.email.toLowerCase();

  const branches = await branchRepository.list(context);
  const branchIds = new Set(branches.map((branch) => String(branch._id)));

  for (const branchId of input.branchIds) {
    if (!branchIds.has(branchId)) {
      throw AppError.validation('A branch does not belong to this business.', {
        branchIds: ['One of the branches is not part of this business.'],
      });
    }
  }

  return withTx(async (session) => {
    const existing = await findUserByEmail(email, session);

    if (existing) {
      const existingMembership = await membershipRepository.findForUserAndBusiness(
        String(existing._id),
        context.businessId,
        { session },
      );

      if (existingMembership) {
        throw AppError.conflict('This person is already a member of the business.');
      }
    }

    const user =
      existing ??
      (await insertUser(
        {
          email,
          name: input.name,
          passwordHash: await hashPassword(input.password),
          locale: context.locale,
        },
        session,
      ));

    await insertMembership(
      new Types.ObjectId(context.businessId),
      {
        userId: user._id,
        role: input.role,
        branchIds: input.branchIds.map((branchId) => new Types.ObjectId(branchId)),
        invitedBy: new Types.ObjectId(context.userId),
      },
      session,
    );

    // The lookup must join the open transaction — outside it the new
    // membership is not yet visible.
    const membership = await membershipRepository.findForUserAndBusiness(
      String(user._id),
      context.businessId,
      { session },
    );

    await recordAudit(
      context,
      {
        action: 'CREATE',
        entityType: 'Membership',
        entityId: String(membership?._id ?? user._id),
        summary: `${email} invited as ${input.role}`,
        after: { email, role: input.role, branchIds: input.branchIds },
      },
      session,
    );

    return { membershipId: String(membership?._id ?? user._id), email };
  });
}

/**
 * Change a member's role.
 *
 * The owner cannot demote themselves — that would leave the business without
 * an owner who can manage it.
 */
export async function changeMemberRole(
  context: AppContext,
  rawInput: unknown,
): Promise<{ membershipId: string; role: Role }> {
  await connectToDatabase();

  const parsed = ChangeRoleInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The role change is not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  if (!ALL_ROLES.includes(input.role)) {
    throw AppError.validation('Unknown role.');
  }

  const membership = await membershipRepository.findById(
    context,
    input.membershipId,
  );

  if (!membership) {
    throw AppError.notFound('Team member not found.');
  }

  if (String(membership.userId) === context.userId) {
    throw AppError.forbidden('You cannot change your own role.');
  }

  const previousRole = membership.role as Role;

  await updateMembershipFields(context, input.membershipId, {
    role: input.role,
  });

  await recordAudit(context, {
    action: 'ROLE_CHANGE',
    entityType: 'Membership',
    entityId: input.membershipId,
    summary: `Role changed from ${previousRole} to ${input.role}`,
    before: { role: previousRole },
    after: { role: input.role },
  });

  return { membershipId: input.membershipId, role: input.role };
}

/**
 * Suspend or restore a member.
 *
 * A suspended member keeps their history but loses access to the business.
 */
export async function setMemberStatus(
  context: AppContext,
  rawInput: unknown,
): Promise<{ membershipId: string; status: 'ACTIVE' | 'SUSPENDED' }> {
  await connectToDatabase();

  const parsed = SetMemberStatusInput.safeParse(rawInput);
  if (!parsed.success) {
    throw AppError.validation(
      'The status change is not valid.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const input = parsed.data;

  const membership = await membershipRepository.findById(
    context,
    input.membershipId,
  );

  if (!membership) {
    throw AppError.notFound('Team member not found.');
  }

  if (String(membership.userId) === context.userId) {
    throw AppError.forbidden('You cannot suspend your own access.');
  }

  await updateMembershipFields(context, input.membershipId, {
    status: input.status,
  });

  await recordAudit(context, {
    action: 'UPDATE',
    entityType: 'Membership',
    entityId: input.membershipId,
    summary: `Member ${input.status === 'SUSPENDED' ? 'suspended' : 'restored'}`,
    before: { status: membership.status },
    after: { status: input.status },
  });

  return { membershipId: input.membershipId, status: input.status };
}
