import type { ToolRegistry } from '../core/tools';
import { h, icon, ICONS } from './dom';

export interface Layout {
  /** Where views are mounted. */
  outlet: HTMLElement;
  /** Highlight the nav entry of the current route. */
  setActive(route: string): void;
}

export interface LayoutOptions {
  registry: ToolRegistry;
  onWipe: () => void;
  /** Trust panel (live facts about the page), shown in the footer. */
  trust?: HTMLElement;
}

export function renderLayout(root: HTMLElement, { registry, onWipe, trust }: LayoutOptions): Layout {
  const navItems = registry.list().map((tool) =>
    tool.status === 'ready'
      ? h('a', { class: 'nav-link', href: `#/${tool.id}`, 'data-route': tool.id }, tool.title)
      : h('span', { class: 'nav-link nav-link--soon', 'aria-disabled': 'true' }, tool.title, h('span', { class: 'soon' }, '· скоро')),
  );

  const header = h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'container header-row' },
      h('a', { class: 'brand', href: '#/' }, icon(ICONS.shield, 26), 'Safe Office Tools'),
      h('nav', { class: 'nav', 'aria-label': 'Инструменты' }, ...navItems),
      h('a', { class: 'header-link', href: '#/security', 'data-route': 'security' }, 'Как это проверить?'),
    ),
  );

  const strip = h(
    'div',
    { class: 'guarantees' },
    h(
      'ul',
      { class: 'container guarantees-row', 'aria-label': 'Гарантии' },
      h('li', {}, icon(ICONS.lock, 16), 'Файлы не покидают ваш браузер'),
      h('li', {}, 'Нет сервера — отправлять некуда'),
      h('li', {}, 'Работает без интернета'),
      h('li', {}, 'Открытый исходный код'),
    ),
  );

  const outlet = h('main', { class: 'container main', id: 'main' });

  const footer = h(
    'footer',
    { class: 'site-footer' },
    trust ? h('div', { class: 'container' }, trust) : null,
    h(
      'div',
      { class: 'container footer-row' },
      h('p', { class: 'footer-note' }, icon(ICONS.lock, 18), 'Мы ничего не сохраняем: ни файлы, ни пароли, ни историю. Закройте вкладку — данные исчезнут.'),
      h('button', { type: 'button', class: 'btn btn--danger', onClick: () => onWipe() }, 'Стереть сейчас'),
    ),
  );

  root.replaceChildren(h('a', { class: 'skip-link', href: '#main' }, 'К содержимому'), header, strip, outlet, footer);

  return {
    outlet,
    setActive(route) {
      for (const link of root.querySelectorAll<HTMLElement>('[data-route]')) {
        if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    },
  };
}
