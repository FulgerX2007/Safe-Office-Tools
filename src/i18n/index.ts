import { en } from './en';
import { INTL_TAG, type Locale } from './plural';
import { ro } from './ro';
import { ru, type Messages } from './ru';

export type { Locale, Messages };
export { INTL_TAG };

export const LOCALES: readonly Locale[] = ['ru', 'ro', 'en'];
export const DEFAULT_LOCALE: Locale = 'en';

/** Shown in the language switcher, each in its own language. */
export const LOCALE_NAMES: Record<Locale, string> = { ru: 'Русский', ro: 'Română', en: 'English' };

const DICTIONARIES: Record<Locale, Messages> = { ru, ro, en };

// Russian until main.ts detects the user's language (keeps unit tests stable).
let current: Locale = 'ru';

/** Messages of the current language. */
export const t = (): Messages => DICTIONARIES[current];
export const getLocale = (): Locale => current;
export const setLocale = (locale: Locale): void => {
  current = locale;
};

export const isLocale = (value: string | null | undefined): value is Locale => LOCALES.includes(value as Locale);

/**
 * `?lang=` wins (the switcher sets it; it survives reloads and bookmarks without
 * any storage), then the browser's preferred languages, then English.
 */
export function detectLocale(search: string, languages: readonly string[]): Locale {
  const fromUrl = new URLSearchParams(search).get('lang')?.toLowerCase();
  if (isLocale(fromUrl)) return fromUrl;
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0];
    if (base === 'mo') return 'ro'; // legacy tag for Moldovan
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** `?lang=ro` link to the same route in another language. */
export function localeHref(locale: Locale, route: string): string {
  return `?lang=${locale}#/${route}`;
}
