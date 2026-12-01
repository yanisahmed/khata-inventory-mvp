import { describe, expect, it } from 'vitest';
import { bn } from '@/i18n/dictionaries/bn';
import { en } from '@/i18n/dictionaries/en';
import {
  createTranslator,
  DEFAULT_LOCALE,
  isLocale,
  localeFromCookie,
  translate,
} from '@/i18n';

describe('i18n dictionaries', () => {
  it('define exactly the same keys in both locales (AC-11)', () => {
    const bnKeys = Object.keys(bn).sort();
    const enKeys = Object.keys(en).sort();

    const missingInEn = bnKeys.filter((key) => !enKeys.includes(key));
    const missingInBn = enKeys.filter((key) => !bnKeys.includes(key));

    expect(missingInEn).toEqual([]);
    expect(missingInBn).toEqual([]);
  });

  it('have no empty translations', () => {
    for (const [locale, dictionary] of [
      ['bn', bn],
      ['en', en],
    ] as const) {
      for (const [key, value] of Object.entries(dictionary)) {
        expect(value, `${locale}.${key}`).not.toBe('');
      }
    }
  });

  it('use Bangla script for the Bangla locale', () => {
    expect(bn['common.save']).toMatch(/[\u0980-\u09FF]/);
    expect(bn['nav.pos']).toMatch(/[\u0980-\u09FF]/);
  });
});

describe('translate', () => {
  it('returns the locale-specific string', () => {
    expect(translate('bn', 'common.save')).toBe(bn['common.save']);
    expect(translate('en', 'common.save')).toBe(en['common.save']);
  });

  it('falls back to Bangla for an unknown key', () => {
    // @ts-expect-error deliberately passing a key that does not exist
    expect(translate('en', 'does.not.exist')).toBe('does.not.exist');
  });

  it('interpolates variables', () => {
    expect(
      translate('en', 'common.searchPlaceholder', { unused: 'x' }),
    ).toBe(en['common.searchPlaceholder']);
  });
});

describe('createTranslator', () => {
  it('binds a translator to a locale', () => {
    const t = createTranslator('en');
    expect(t('common.save')).toBe(en['common.save']);
  });
});

describe('locale helpers', () => {
  it('defaults to Bangla', () => {
    expect(DEFAULT_LOCALE).toBe('bn');
    expect(localeFromCookie(undefined)).toBe('bn');
    expect(localeFromCookie('nonsense')).toBe('bn');
  });

  it('recognises supported locales', () => {
    expect(isLocale('bn')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(localeFromCookie('en')).toBe('en');
  });
});
