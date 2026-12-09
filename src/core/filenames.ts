// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const MAX_BASE_LENGTH = 100;

/**
 * A file name without the given extensions, safe to reuse in a download name:
 * "Договор: аренда 2026.PDF" → "Договор_аренда_2026".
 */
export function safeBaseName(fileName: string, extensions: readonly string[], fallback = 'document'): string {
  const ext = new RegExp(`\\.(${extensions.join('|')})$`, 'i');
  const name = fileName
    .replace(ext, '')
    .replace(/\s+/g, '_')
    .replace(FORBIDDEN, '')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, MAX_BASE_LENGTH);
  return name || fallback;
}
