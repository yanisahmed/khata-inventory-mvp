import { bn, type TranslationKey } from './dictionaries/bn';
import { en } from './dictionaries/en';
import type { Locale } from '@/types/domain';

/**
 * Lightweight typed i18n (plan D6).
 *
 * Bangla is the default. Both dictionaries are plain objects so the compiler
 * checks key usage; a unit test asserts the two dictionaries stay in sync.
 */

export type { TranslationKey };

const dictionaries: Record<Locale, Record<string, string>> = {
  bn: bn as Record<string, string>,
  en: en as Record<string, string>,
};

export const DEFAULT_LOCALE: Locale = 'bn';
export const AVAILABLE_LOCALES: Locale[] = ['bn', 'en'];

/** Translate a key, falling back to Bangla then to the key itself. */
export function translate(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const dictionary = dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
  let text = dictionary[key] ?? dictionaries[DEFAULT_LOCALE][key] ?? key;

  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), String(value));
    }
  }

  return text;
}

/** Bind a translator to a locale. */
export function createTranslator(locale: Locale) {
  return (key: TranslationKey, vars?: Record<string, string | number>) =>
    translate(locale, key, vars);
}

export type Translator = ReturnType<typeof createTranslator>;

/** True when the value is a supported locale. */
export function isLocale(value: unknown): value is Locale {
  return value === 'bn' || value === 'en';
}

/** The locale recorded in a cookie, falling back to the default. */
export function localeFromCookie(value: string | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
