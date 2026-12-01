'use server';

import { revalidatePath } from 'next/cache';
import { requireContext } from '@/modules/auth/session';
import { toErrorResult, ok } from '@/modules/common/errors';
import {
  changeMemberRole,
  inviteTeamMember,
  setMemberStatus,
  type ChangeRoleInput,
  type InviteMemberInput,
  type SetMemberStatusInput,
} from '@/modules/team/service';
import type { ActionResult } from '@/types/domain';

/**
 * Team server actions (plan §10.2, §13).
 *
 * The permission is resolved from the session — the client never states who is
 * acting (plan §13).
 */

export async function inviteTeamMemberAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof inviteTeamMember>>>> {
  try {
    const context = await requireContext('TEAM_MANAGE');

    const result = await inviteTeamMember(context, rawInput);

    revalidatePath('/team');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function changeMemberRoleAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof changeMemberRole>>>> {
  try {
    const context = await requireContext('TEAM_MANAGE');

    const result = await changeMemberRole(context, rawInput);

    revalidatePath('/team');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function setMemberStatusAction(
  rawInput: unknown,
): Promise<ActionResult<Awaited<ReturnType<typeof setMemberStatus>>>> {
  try {
    const context = await requireContext('TEAM_MANAGE');

    const result = await setMemberStatus(context, rawInput);

    revalidatePath('/team');

    return ok(result);
  } catch (error) {
    return toErrorResult(error);
  }
}

export type { ChangeRoleInput, InviteMemberInput, SetMemberStatusInput };
