import { describe, expect, it } from 'vitest';
import { cspHeader } from '../../security/csp';
import { SOURCE_URL } from '../core/build-info';
import { securityPage } from './security-page';

describe('securityPage', () => {
  it('shows the real CSP, the build and a link to the source', () => {
    const el = document.createElement('div');
    securityPage(el);
    expect(el.querySelector('h1')?.textContent).toBe('Как это проверить');
    expect(el.querySelector('pre')?.textContent?.replace(/\n/g, ' ')).toBe(cspHeader());
    expect(el.querySelector('[data-build]')?.textContent).toBe('dev · unknown');
    const link = el.querySelector<HTMLAnchorElement>(`a[href="${SOURCE_URL}"]`)!;
    expect(link.rel).toContain('noopener');
  });

  it('covers every topic of the plan', () => {
    const el = document.createElement('div');
    securityPage(el);
    const headings = [...el.querySelectorAll('h2')].map((h) => h.textContent);
    expect(headings).toEqual([
      'Что происходит с файлом',
      'Главная гарантия — политика безопасности (CSP)',
      'Счётчик запросов — подсказка, а не гарантия',
      'Проверьте сами',
      'Это тот самый код?',
      'Исходный код',
    ]);
  });
});
