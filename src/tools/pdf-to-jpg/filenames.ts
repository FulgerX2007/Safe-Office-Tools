import { safeBaseName } from '../../core/filenames';

/** "Договор: аренда 2026.PDF" → "Договор_аренда_2026". */
export const baseName = (fileName: string): string => safeBaseName(fileName, ['pdf']);

/** Zero-padded to the width of the page count, at least two digits. */
export function pageFileName(base: string, page: number, pageCount: number): string {
  const width = Math.max(2, String(pageCount).length);
  return `${base}_p${String(page).padStart(width, '0')}.jpg`;
}

export function zipFileName(base: string): string {
  return `${base}_jpg.zip`;
}
