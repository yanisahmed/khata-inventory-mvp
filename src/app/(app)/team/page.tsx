import { PageHeader, EmptyState, DateText } from '@/components/shared/display';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { listTeamMembers } from '@/modules/team/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';
import {
  ChangeRoleButton,
  InviteMemberButton,
  MemberStatusButton,
} from '@/components/team/team-controls';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Team (plan Â§5.2, screen 23).
 *
 * The role column shows what each member can do â€” a role is a permission set,
 * so the list is the answer to "who can void a sale?".
 */
export default async function TeamPage() {
  await connection();

  const context = await requirePageContext('TEAM_MANAGE');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [members, branches] = await Promise.all([
    listTeamMembers(context),
    branchRepository.list(context),
  ]);

  const branchNameById = new Map(
    branches.map((branch) => [String(branch._id), branch.name]),
  );

  const branchOptions = branches.map((branch) => ({
    id: String(branch._id),
    name: branch.name,
  }));

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <PageHeader
        title={t('team.title')}
        actions={<InviteMemberButton label={t('team.invite')} branches={branchOptions} />}
      />

      {members.length === 0 ? (
        <EmptyState title={t('common.empty')} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('team.member')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.email')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.role')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('team.branchAccess')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.status')}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium text-muted">
                      {t('common.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {members.map((member) => {
                    const isSelf = member.userId === context.userId;

                    return (
                      <tr key={member.membershipId}>
                        <td className="px-4 py-2.5 font-medium">
                          {member.name}
                          {member.joinedAt ? (
                            <span className="ml-1 text-xs text-muted">
                              <DateText value={member.joinedAt} locale={locale} />
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 text-muted">{member.email}</td>
                        <td className="px-4 py-2.5">
                          <Badge variant="primary">{t(`role.${member.role}`)}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-muted">
                          {member.branchIds.length === 0
                            ? t('common.all')
                            : member.branchIds
                                .map(
                                  (branchId) =>
                                    branchNameById.get(branchId) ?? branchId,
                                )
                                .join(', ')}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge
                            variant={
                              member.status === 'ACTIVE'
                                ? 'success'
                                : member.status === 'SUSPENDED'
                                  ? 'destructive'
                                  : 'warning'
                            }
                          >
                            {member.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          {isSelf ? (
                            <span className="text-muted">â€”</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              <ChangeRoleButton
                                membershipId={member.membershipId}
                                currentRole={member.role}
                                label={t('team.changeRole')}
                                saveLabel={t('common.save')}
                                cancelLabel={t('common.cancel')}
                              />
                              <MemberStatusButton
                                membershipId={member.membershipId}
                                isSuspended={member.status === 'SUSPENDED'}
                                suspendLabel={t('team.suspend')}
                                restoreLabel={t('common.active')}
                                error={t('error.generic')}
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}