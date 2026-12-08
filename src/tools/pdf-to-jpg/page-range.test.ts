import { describe, expect, it } from 'vitest';
import { formatPageRange, PageRangeError, parsePageRange } from './page-range';

const ok = (input: string, count = 12) => {
  const r = parsePageRange(input, count);
  if (!r.ok) throw r.error;
  return r.value;
};
const err = (input: string, count = 12) => {
  const r = parsePageRange(input, count);
  if (r.ok) throw new Error(`expected an error for "${input}"`);
  return r.error;
};

describe('parsePageRange', () => {
  it.each([
    ['', [1, 2, 3, 4]],
    ['   ', [1, 2, 3, 4]],
    ['2', [2]],
    ['1-3', [1, 2, 3]],
    ['1-3, 4', [1, 2, 3, 4]],
    [' 4 , 1 - 2 ', [1, 2, 4]],
    ['3,3,2-3', [2, 3]],
    ['1–2', [1, 2]],
    ['1;3', [1, 3]],
    ['2,,3,', [2, 3]],
    ['4-4', [4]],
  ])('"%s" → %j', (input, expected) => {
    expect(ok(input, 4)).toEqual(expected);
  });

  it.each([
    ['0', /от 1 до 12/],
    ['13', /от 1 до 12/],
    ['1-13', /от 1 до 12/],
    ['5-2', /Начало диапазона больше конца/],
    ['abc', /Не понимаю «abc»/],
    ['1-', /Не понимаю/],
    ['-3', /Не понимаю/],
    ['1.5', /Не понимаю/],
    [',', /ни одной страницы/],
  ])('"%s" is an error', (input, message) => {
    const e = err(input);
    expect(e).toBeInstanceOf(PageRangeError);
    expect(e.message).toMatch(message);
  });

  it('reports the 1-based position of the bad part', () => {
    expect(err('1-3, abc').position).toBe(6);
    expect(err('  x').position).toBe(3);
  });

  it('does not shadow the built-in RangeError', () => {
    expect(err('0')).not.toBeInstanceOf(RangeError);
  });

  it('rejects an invalid page count', () => {
    expect(() => parsePageRange('1', 0)).toThrow(/Invalid page count/);
  });
});

describe('formatPageRange', () => {
  it.each([
    [[], ''],
    [[5], '5'],
    [[1, 2, 3, 5, 8, 9, 10, 11, 12], '1-3, 5, 8-12'],
    [[3, 1, 2, 2], '1-3'],
    [[1, 3, 5], '1, 3, 5'],
  ])('%j → "%s"', (pages, expected) => {
    expect(formatPageRange(pages)).toBe(expected);
  });

  it('round-trips with parsePageRange', () => {
    for (const pages of [[1], [1, 2, 3, 5, 8, 9, 10, 11, 12], [2, 4, 6, 7, 8]]) {
      expect(ok(formatPageRange(pages))).toEqual(pages);
    }
  });
});
