import type { Mount } from '../core/tools';
import { h } from './dom';

// Full content arrives in Task 12.
export const securityPage: Mount = (el) => {
  el.replaceChildren(
    h('h1', {}, 'Как это проверить'),
    h('p', { class: 'lead' }, 'Конвертация идёт в вашем браузере. Политика безопасности (CSP) запрещает странице и её фоновым процессам отправлять данные на другие сайты.'),
  );
  return () => {};
};
