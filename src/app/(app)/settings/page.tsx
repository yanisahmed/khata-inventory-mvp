import { PageHeader, EmptyState, MoneyText } from '@/components/shared/display';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requirePageContext } from '@/modules/auth/session';
import { createTranslator, localeFromCookie } from '@/i18n';
import { cookies } from 'next/headers';
import { getBusinessSettings } from '@/modules/settings/service';
import { getCashAccounts } from '@/modules/payments/service';
import { branchRepository } from '@/db/repositories/business.repository';
import { connection } from 'next/server';
import {
  BusinessSettingsForm,
  NewBranchButton,
  NewCashAccountButton,
} from '@/components/settings/settings-forms';

/**
 * This route reads the session and the database at request time.
 */
export const instant = false;

/**
 * Settings (plan Â§5.2, screen 24).
 *
 * The business details, the branches and the cash accounts are grouped
 * separately, because each is a different kind of record.
 */
export default async function SettingsPage() {
  await connection();

  const context = await requirePageContext('BUSINESS_SETTINGS');
  const cookieStore = await cookies();
  const locale = localeFromCookie(
    cookieStore.get('kd_locale')?.value ?? context.locale,
  );
  const t = createTranslator(locale);

  const [business, accounts, branches] = await Promise.all([
    getBusinessSettings(context),
    getCashAccounts(context),
    branchRepository.list(context),
  ]);

  if (!business) {
    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-4">
        <PageHeader title={t('settings.title')} />
        <EmptyState title={t('error.notFound')} />
      </div>
    );
  }

  const defaultBranch = branches.find((branch) => branch.isDefault) ?? branches[0];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <PageHeader title={t('settings.title')} />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('settings.business')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <BusinessSettingsForm
            name={business.name}
            type={business.type}
            addressLine={business.addressLine}
            city={business.city}
            phone={business.phone}
            email={business.email}
            taxRateBps={business.taxRateBps}
            taxInclusive={business.taxInclusive}
            creditLimitEnabled={business.creditLimitEnabled}
            lowStockNotificationsEnabled={business.lowStockNotificationsEnabled}
            labels={{
              businessName: t('onboarding.businessName'),
              businessType: t('onboarding.businessType'),
              address: t('common.address'),
              city: t('common.city'),
              phone: t('common.phone'),
              email: t('common.email'),
              taxRate: t('settings.taxRate'),
              taxInclusive: t('pos.taxRate'),
              creditLimitMode: t('settings.creditLimitMode'),
              lowStock: t('notification.lowStock'),
              save: t('common.save'),
              cancel: t('common.cancel'),
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('settings.branches')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <NewBranchButton
            label={t('common.create')}
            title={t('settings.branches')}
            nameLabel={t('common.name')}
            codeLabel={t('onboarding.branchCode')}
            addressLabel={t('common.address')}
            phoneLabel={t('common.phone')}
            saveLabel={t('common.save')}
            cancelLabel={t('common.cancel')}
          />

          {branches.length === 0 ? (
            <EmptyState title={t('common.empty')} />
          ) : (
            <ul className="flex flex-col gap-2">
              {branches.map((branch) => (
                <li
                  key={String(branch._id)}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius)] border border-border px-3 py-2"
                >
                  <span className="font-medium">{branch.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="tnum text-xs text-muted">{branch.code}</span>
                    {branch.isDefault ? (
                      <Badge variant="primary">{t('common.default')}</Badge>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">
            {t('settings.accounts')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <NewCashAccountButton
            label={t('payment.newAccount')}
            title={t('settings.accounts')}
            nameLabel={t('payment.accountName')}
            typeLabel={t('payment.accountType')}
            openingLabel={t('payment.opening')}
            saveLabel={t('common.save')}
            cancelLabel={t('common.cancel')}
            branchId={defaultBranch ? String(defaultBranch._id) : ''}
          />

          {accounts.length === 0 ? (
            <EmptyState title={t('common.empty')} />
          ) : (
            <ul className="flex flex-col gap-2">
              {accounts.map((account) => (
                <li
                  key={String(account._id)}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius)] border border-border px-3 py-2"
                >
                  <span className="font-medium">{account.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-muted">{account.type}</span>
                    <span className="tnum text-sm">
                      <MoneyText poisha={account.balanceP} locale={locale} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}