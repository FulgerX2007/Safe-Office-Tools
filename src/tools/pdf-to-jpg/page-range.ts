export class PageRangeError extends Error {
  /** 1-based character position of the offending part, for the UI. */
  readonly position: number;
  constructor(message: string, position: number) {
    super(message);
    this.name = 'PageRangeError';
    this.position = position;
  }
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

const EXAMPLE = 'Пример: 1-3, 5, 8-12';

/**
 * Parse "1-3, 5, 8-12" into sorted unique page numbers.
 * An empty (or blank) input means every page.
 */
export function parsePageRange(input: string, pageCount: number): Result<number[], PageRangeError> {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error(`Invalid page count: ${pageCount}`);
  if (input.trim() === '') return { ok: true, value: Array.from({ length: pageCount }, (_, i) => i + 1) };

  const pages = new Set<number>();
  const fail = (message: string, position: number): Result<number[], PageRangeError> => ({ ok: false, error: new PageRangeError(message, position) });
  const outOfRange = `Номер страницы должен быть от 1 до ${pageCount}`;

  let offset = 0;
  for (const raw of input.split(/[,;]/)) {
    const position = offset + (raw.length - raw.trimStart().length) + 1;
    offset += raw.length + 1;
    const part = raw.trim();
    if (part === '') continue;

    const m = /^(\d+)\s*(?:[-–—]\s*(\d+))?$/.exec(part);
    if (!m) return fail(`Не понимаю «${part}». ${EXAMPLE}`, position);

    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from < 1 || from > pageCount || to < 1 || to > pageCount) return fail(`${outOfRange}: «${part}»`, position);
    if (from > to) return fail(`Начало диапазона больше конца: «${part}»`, position);
    for (let p = from; p <= to; p++) pages.add(p);
  }

  if (pages.size === 0) return fail(`Не указано ни одной страницы. ${EXAMPLE}`, 1);
  return { ok: true, value: [...pages].sort((a, b) => a - b) };
}

/** Inverse of parsePageRange: [1,2,3,5] → "1-3, 5". */
export function formatPageRange(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i]!;
    let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i]!;
    parts.push(start === end ? String(start) : `${start}-${end}`);
    i++;
  }
  return parts.join(', ');
}
