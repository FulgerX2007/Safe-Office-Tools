import { describe, expect, it } from 'vitest';
import { formatBytes, pagesWord, plural } from './format';

describe('formatBytes', () => {
  it.each([
    [0, '0 Б'],
    [1023, '1 023 Б'],
    [1536, '2 КБ'],
    [2_400_000, '2,3 МБ'],
    [3 * 1024 ** 3, '3 ГБ'],
  ])('%i → %s', (n, s) => expect(formatBytes(n).replace(/\u00a0|\u202f/g, ' ')).toBe(s));
});

describe('plural', () => {
  it.each([
    [1, 'страница'],
    [2, 'страницы'],
    [5, 'страниц'],
    [11, 'страниц'],
    [12, 'страниц'],
    [21, 'страница'],
    [22, 'страницы'],
    [111, 'страниц'],
  ])('%i → %s', (n, word) => expect(pagesWord(n)).toBe(word));

  it('is generic', () => expect(plural(3, 'a', 'b', 'c')).toBe('b'));
});
