import { afterEach, describe, expect, it } from 'vitest';
import { formatBytes } from '../ui/format';
import { en } from './en';
import { detectLocale, getLocale, localeHref, LOCALES, setLocale, t } from './index';
import { count } from './plural';
import { ro } from './ro';
import { ru } from './ru';

afterEach(() => setLocale('ru'));

const CYRILLIC = /[Ѐ-ӿ]/;

/** Every leaf of a dictionary as [path, text]; functions are called with sample arguments. */
function leaves(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return [[path, String((value as (...a: unknown[]) => unknown)(3, 7, 12))]];
  if (Array.isArray(value)) return value.flatMap((v, i) => leaves(v, `${path}[${i}]`));
  return Object.entries(value as object).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
}

describe('dictionaries', () => {
  const paths = (d: unknown) => leaves(d).map(([p]) => p);

  it.each([
    ['ro', ro],
    ['en', en],
  ])('%s has exactly the keys (and list lengths) of ru', (_name, dict) => {
    expect(paths(dict)).toEqual(paths(ru));
  });

  it.each([
    ['ru', ru],
    ['ro', ro],
    ['en', en],
  ])('%s has no empty texts', (_name, dict) => {
    for (const [path, text] of leaves(dict)) expect(text.trim(), path).not.toBe('');
  });

  it.each([
    ['ro', ro],
    ['en', en],
  ])('%s contains no Russian text', (_name, dict) => {
    for (const [path, text] of leaves(dict)) expect(CYRILLIC.test(text), `${path}: ${text}`).toBe(false);
  });

  it('keeps the inline code markers balanced', () => {
    for (const dict of [ru, ro, en]) {
      for (const [path, text] of leaves(dict.security)) expect(text.split('`').length % 2, path).toBe(1);
    }
  });
});

describe('plurals', () => {
  it.each([
    [1, '1 страница'],
    [2, '2 страницы'],
    [5, '5 страниц'],
    [11, '11 страниц'],
    [21, '21 страница'],
    [22, '22 страницы'],
    [111, '111 страниц'],
  ])('ru %i → %s', (n, text) => expect(ru.pdf.pages(n)).toBe(text));

  it.each([
    [1, '1 pagină'],
    [2, '2 pagini'],
    [19, '19 pagini'],
    [20, '20 de pagini'],
    [101, '101 pagini'],
    [120, '120 de pagini'],
  ])('ro %i → %s', (n, text) => expect(ro.pdf.pages(n)).toBe(text));

  it.each([
    [1, '1 page'],
    [0, '0 pages'],
    [2, '2 pages'],
  ])('en %i → %s', (n, text) => expect(en.pdf.pages(n)).toBe(text));

  it('falls back to "other" when a form is missing', () => {
    expect(count('ru', 5, { one: '# x', other: '# y' })).toBe('5 y');
  });
});

describe('detectLocale', () => {
  it.each([
    ['?lang=ro', ['ru-RU'], 'ro'],
    ['?lang=EN', ['ro'], 'en'],
    ['?lang=de', ['ru'], 'ru'],
    ['', ['ro-MD', 'ru'], 'ro'],
    ['', ['mo'], 'ro'],
    ['', ['ru-MD'], 'ru'],
    ['', ['de-DE', 'en-GB'], 'en'],
    ['', ['de-DE', 'fr'], 'en'],
    ['', [], 'en'],
  ] as const)('%s + %j → %s', (search, languages, locale) => {
    expect(detectLocale(search, languages)).toBe(locale);
  });
});

describe('locale state', () => {
  it('defaults to Russian and switches', () => {
    expect(getLocale()).toBe('ru');
    expect(t()).toBe(ru);
    setLocale('ro');
    expect(t()).toBe(ro);
    expect(LOCALES).toEqual(['ru', 'ro', 'en']);
  });

  it('builds language links that keep the route', () => {
    expect(localeHref('ro', 'pdf-to-jpg')).toBe('?lang=ro#/pdf-to-jpg');
    expect(localeHref('en', '')).toBe('?lang=en#/');
  });
});

describe('formatBytes', () => {
  const norm = (s: string) => s.replace(/\u00a0|\u202f/g, ' ');
  it.each([
    ['ru', 0, '0 Б'],
    ['ru', 1023, '1 023 Б'],
    ['ru', 1536, '2 КБ'],
    ['ru', 2_400_000, '2,3 МБ'],
    ['ru', 3 * 1024 ** 3, '3 ГБ'],
    ['ro', 2_400_000, '2,3 MB'],
    ['en', 2_400_000, '2.3 MB'],
    ['en', 1023, '1,023 B'],
  ] as const)('%s %i → %s', (locale, n, text) => {
    setLocale(locale);
    expect(norm(formatBytes(n))).toBe(text);
  });
});
