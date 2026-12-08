import { getLocale, INTL_TAG, t } from '../i18n';

/** 2_400_000 → "2,3 МБ" (ru) / "2.3 MB" (en). */
export function formatBytes(bytes: number): string {
  const tag = INTL_TAG[getLocale()];
  const u = t().units;
  const nf = (digits: number) => new Intl.NumberFormat(tag, { maximumFractionDigits: digits });
  if (bytes < 1024) return `${nf(0).format(bytes)} ${u.b}`;
  if (bytes < 1024 * 1024) return `${nf(0).format(bytes / 1024)} ${u.kb}`;
  if (bytes < 1024 ** 3) return `${nf(1).format(bytes / 1024 ** 2)} ${u.mb}`;
  return `${nf(1).format(bytes / 1024 ** 3)} ${u.gb}`;
}
