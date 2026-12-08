// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const MAX_BASE_LENGTH = 100;

/** "Договор: аренда 2026.PDF" → "Договор_аренда_2026". */
export function baseName(fileName: string): string {
  const name = fileName
    .replace(/\.pdf$/i, '')
    .replace(/\s+/g, '_')
    .replace(FORBIDDEN, '')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, MAX_BASE_LENGTH);
  return name || 'document';
}

/** Zero-padded to the width of the page count, at least two digits. */
export function pageFileName(base: string, page: number, pageCount: number): string {
  const width = Math.max(2, String(pageCount).length);
  return `${base}_p${String(page).padStart(width, '0')}.jpg`;
}

export function zipFileName(base: string): string {
  return `${base}_jpg.zip`;
}
