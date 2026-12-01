import { Sidebar } from '@/components/layout/sidebar';
import { TopBar } from '@/components/layout/topbar';
import { MobileNav } from '@/components/layout/mobile-nav';
import { LocaleProvider } from '@/i18n/provider';
import { requirePageContext } from '@/modules/auth/session';
import { permissionsFor } from '@/modules/auth/permissions';
import { branchRepository } from '@/db/repositories/business.repository';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { localeFromCookie } from '@/i18n';
import type { Locale } from '@/types/domain';
import { Toaster } from '@/components/ui/toaster';

/**
 * Authenticated app shell (plan §5.1).
 *
 * The layout resolves the session context server-side; the client shell
 * receives only the data it needs to render. Every page under this layout
 * inherits the same business scoping.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The shell resolves the session and reads request cookies, so it must be
  // rendered on demand rather than prerendered.
  await connection();

  const context = await requirePageContext();
  const branches = await branchRepository.list(context);
  const permissions = permissionsFor(context.role);

  const cookieStore = await cookies();
  const branchCookie = cookieStore.get('kd_branch')?.value ?? null;
  const activeBranchId =
    branches.find((branch) => String(branch._id) === branchCookie)?._id ??
    branches[0]?._id ??
    null;

  const locale: Locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );

  return (
    <LocaleProvider locale={locale}>
      <div className="flex min-h-screen bg-background">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Sidebar permissions={permissions} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            businessName={await getBusinessName(context.businessId)}
            branches={branches.map((branch) => ({
              id: String(branch._id),
              name: branch.name,
              code: branch.code,
            }))}
            activeBranchId={activeBranchId ? String(activeBranchId) : null}
            locale={locale}
            userName={await getUserName(context.userId)}
          />
          <main
            id="main"
            className="flex-1 px-3 pb-20 pt-4 sm:px-4 lg:pb-6"
          >
            {children}
          </main>
        </div>
        <MobileNav permissions={permissions} />
      </div>
      <Toaster />
    </LocaleProvider>
  );
}

async function getBusinessName(businessId: string): Promise<string> {
  const { BusinessModel } = await import('@/db/models/business.model');
  const business = await BusinessModel.findById(businessId)
    .select('name')
    .lean()
    .exec();
  return business?.name ?? 'KhataDesk';
}

async function getUserName(userId: string): Promise<string> {
  const { UserModel } = await import('@/db/models/user.model');
  const user = await UserModel.findById(userId).select('name').lean().exec();
  return user?.name ?? '';
}
