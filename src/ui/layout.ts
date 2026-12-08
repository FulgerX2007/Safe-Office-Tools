import type { ToolRegistry } from '../core/tools';
import { getLocale, LOCALE_NAMES, LOCALES, localeHref, t } from '../i18n';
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
  const m = t().layout;
  const current = getLocale();
  // Only working tools; upcoming ones are announced as cards on the home page
  // (their names, especially in Romanian, would wrap the header).
  const navItems = registry
    .list()
    .filter((tool) => tool.status === 'ready')
    .map((tool) => h('a', { class: 'nav-link', href: `#/${tool.id}`, 'data-route': tool.id }, tool.title));

  // Switching language is a navigation (?lang=xx): no storage needed, and it survives reloads.
  const langLinks = LOCALES.map((locale) =>
    h(
      'a',
      {
        class: 'lang-link',
        href: localeHref(locale, ''),
        hreflang: locale,
        lang: locale,
        title: LOCALE_NAMES[locale],
        'data-lang': locale,
        'aria-current': locale === current ? 'true' : undefined,
      },
      locale.toUpperCase(),
    ),
  );

  const header = h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'container header-row' },
      h('a', { class: 'brand', href: '#/' }, icon(ICONS.shield, 26), 'Safe Office Tools'),
      h('nav', { class: 'nav', 'aria-label': m.tools }, ...navItems),
      h('a', { class: 'header-link', href: '#/security', 'data-route': 'security' }, m.verify),
      h('nav', { class: 'lang', 'aria-label': m.language }, ...langLinks),
    ),
  );

  const strip = h(
    'div',
    { class: 'guarantees' },
    h(
      'ul',
      { class: 'container guarantees-row', 'aria-label': m.guarantees },
      ...m.guarantee.map((text, i) => h('li', {}, i === 0 ? icon(ICONS.lock, 16) : null, text)),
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
      h('p', { class: 'footer-note' }, icon(ICONS.lock, 18), m.footerNote),
      h('button', { type: 'button', class: 'btn btn--danger', onClick: () => onWipe() }, m.wipe),
    ),
  );

  root.replaceChildren(h('a', { class: 'skip-link', href: '#main' }, m.skip), header, strip, outlet, footer);

  return {
    outlet,
    setActive(route) {
      for (const link of langLinks) link.setAttribute('href', localeHref(link.dataset.lang as (typeof LOCALES)[number], route));
      for (const link of root.querySelectorAll<HTMLElement>('[data-route]')) {
        if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    },
  };
}
