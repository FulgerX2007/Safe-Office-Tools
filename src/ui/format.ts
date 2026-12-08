const nf1 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** 2_400_000 → "2,3 МБ". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${nf0.format(bytes)} Б`;
  if (bytes < 1024 * 1024) return `${nf0.format(bytes / 1024)} КБ`;
  if (bytes < 1024 ** 3) return `${nf1.format(bytes / 1024 ** 2)} МБ`;
  return `${nf1.format(bytes / 1024 ** 3)} ГБ`;
}

/** Russian plural: plural(5, 'страница', 'страницы', 'страниц') → "страниц". */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export const pagesWord = (n: number) => plural(n, 'страница', 'страницы', 'страниц');
export const filesWord = (n: number) => plural(n, 'файл', 'файла', 'файлов');
