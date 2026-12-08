import type { Mount, ToolRegistry } from '../core/tools';
import { t } from '../i18n';
import { h, icon, ICONS } from './dom';

export function homePage(registry: ToolRegistry): Mount {
  return (el) => {
    const m = t().home;
    const cards = registry.list().map((tool) => {
      const body = [h('h3', { class: 'card-title' }, tool.title), h('p', { class: 'card-text' }, tool.description)];
      return tool.status === 'ready'
        ? h('a', { class: 'card', href: `#/${tool.id}` }, icon(ICONS.file, 28), ...body)
        : h('div', { class: 'card card--soon', 'aria-disabled': 'true' }, icon(ICONS.file, 28), ...body, h('span', { class: 'badge' }, m.soon));
    });

    el.replaceChildren(
      h(
        'section',
        { class: 'hero' },
        h('h1', {}, m.title),
        h('p', { class: 'lead' }, m.lead),
      ),
      h('section', { 'aria-label': t().layout.tools }, h('div', { class: 'cards' }, ...cards)),
    );
    return () => {};
  };
}
