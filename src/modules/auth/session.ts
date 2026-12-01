import { auth } from '@/lib/auth';
import { membershipRepository } from '@/db/repositories/business.repository';
import { AppError } from '@/modules/common/errors';
import type { AppContext, Role } from '@/types/domain';
import { hasPermission, type Permission } from './permissions';

/**
 * Session context resolution (plan §13, §15.1).
 *
 * The context is derived from the SERVER session — never from client input.
 * A business id supplied by the client is ignored; the membership lookup
 * decides which businesses the user may act in.
 */

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  locale: 'bn' | 'en';
  businessId: string;
}

/**
 * Build the authorization context for a page, redirecting to the sign-in
 * screen when there is no session.
 *
 * `requireContext` throws, which is right for server actions but wrong for a
 * page: an unauthenticated visitor should be sent to the login screen, not
 * shown a server error. The permission check still happens server-side.
 */
export async function requirePageContext(
  permission?: Permission,
): Promise<AppContext> {
  try {
    return await requireContext(permission);
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN')
    ) {
      const { redirect } = await import('next/navigation');
      redirect('/login');
    }
    throw error;
  }
}

/**
 * Resolve the session user for the active business.
 *
 * The active business is the one selected in the `kd_business` cookie, or the
 * user's only business when they have exactly one.
 */
export async function resolveSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const userId = session.user.id;
  const memberships = await membershipRepository.listForUser(userId);

  if (memberships.length === 0) return null;

  const requested = await readActiveBusinessId();
  const match =
    memberships.find((m) => String(m.businessId) === requested) ?? memberships[0];

  return {
    id: userId,
    email: session.user.email ?? '',
    name: session.user.name ?? '',
    locale: session.user.locale ?? 'bn',
    businessId: String(match.businessId),
  };
}

/**
 * Build the full authorization context for the active business.
 *
 * @param permission Optional permission to require. When set and not held by
 *   the role, throws FORBIDDEN.
 */
export async function requireContext(
  permission?: Permission,
): Promise<AppContext> {
  const sessionUser = await resolveSessionUser();
  if (!sessionUser) {
    throw AppError.unauthenticated();
  }

  const membership = await membershipRepository.findForUserAndBusiness(
    sessionUser.id,
    sessionUser.businessId,
  );

  if (!membership || membership.status !== 'ACTIVE') {
    throw AppError.forbidden('You no longer have access to this business.');
  }

  const role = membership.role as Role;

  if (permission && !hasPermission(role, permission)) {
    throw AppError.forbidden(
      `Your role (${role}) does not allow this action.`,
    );
  }

  return {
    userId: sessionUser.id,
    businessId: sessionUser.businessId,
    branchIds: (membership.branchIds ?? []).map((id) => String(id)),
    role,
    locale: sessionUser.locale,
  };
}

/** Read the active business id from the request cookie. */
async function readActiveBusinessId(): Promise<string | null> {
  try {
    const { cookies } = await import('next/headers');
    const store = await cookies();
    return store.get('kd_business')?.value ?? null;
  } catch {
    return null;
  }
}
