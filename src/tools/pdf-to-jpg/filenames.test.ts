import { describe, expect, it } from 'vitest';
import { baseName, pageFileName, zipFileName } from './filenames';

describe('baseName', () => {
  it.each([
    ['report.pdf', 'report'],
    ['REPORT.PDF', 'REPORT'],
    ['Договор аренды 2026.pdf', 'Договор_аренды_2026'],
    ['a:b*c?"d<e>f|g/h\\i.pdf', 'abcdefghi'],
    ['tab\there.pdf', 'tab_here'],
    ['...hidden.pdf', 'hidden'],
    ['.pdf', 'document'],
    ['???.pdf', 'document'],
    ['no-extension', 'no-extension'],
  ])('%s → %s', (input, expected) => expect(baseName(input)).toBe(expected));

  it('caps very long names', () => {
    expect(baseName(`${'я'.repeat(300)}.pdf`)).toHaveLength(100);
  });
});

describe('pageFileName', () => {
  it.each([
    [1, 9, 'doc_p01.jpg'],
    [9, 9, 'doc_p09.jpg'],
    [10, 10, 'doc_p10.jpg'],
    [7, 100, 'doc_p007.jpg'],
    [100, 100, 'doc_p100.jpg'],
    [42, 1200, 'doc_p0042.jpg'],
  ])('page %i of %i → %s', (page, count, expected) => expect(pageFileName('doc', page, count)).toBe(expected));

  it('keeps Cyrillic', () => {
    expect(pageFileName('Договор', 1, 3)).toBe('Договор_p01.jpg');
  });
});

describe('zipFileName', () => {
  it('appends _jpg.zip', () => expect(zipFileName('Договор')).toBe('Договор_jpg.zip'));
});
