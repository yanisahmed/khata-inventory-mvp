'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  createTranslator,
  DEFAULT_LOCALE,
  type Translator,
} from '@/i18n';
import type { Locale } from '@/types/domain';

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

/** Provide the active locale to client components. */
export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const value = useMemo(() => locale, [locale]);
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

/** The active locale in a client component. */
export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** A translator bound to the active locale. */
export function useTranslation(): Translator {
  const locale = useLocale();
  return useMemo(() => createTranslator(locale), [locale]);
}
