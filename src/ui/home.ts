import type { Mount, ToolRegistry } from '../core/tools';
import { h, icon, ICONS } from './dom';

export function homePage(registry: ToolRegistry): Mount {
  return (el) => {
    const cards = registry.list().map((tool) => {
      const body = [h('h3', { class: 'card-title' }, tool.title), h('p', { class: 'card-text' }, tool.description)];
      return tool.status === 'ready'
        ? h('a', { class: 'card', href: `#/${tool.id}` }, icon(ICONS.file, 28), ...body)
        : h('div', { class: 'card card--soon', 'aria-disabled': 'true' }, icon(ICONS.file, 28), ...body, h('span', { class: 'badge' }, 'Скоро'));
    });

    el.replaceChildren(
      h(
        'section',
        { class: 'hero' },
        h('h1', {}, 'Конвертация файлов без отправки на сервер'),
        h('p', { class: 'lead' }, 'Всё происходит прямо в вашем браузере. Документы не загружаются в интернет — у нас просто нет сервера, куда их можно было бы отправить.'),
      ),
      h('section', { 'aria-label': 'Инструменты' }, h('div', { class: 'cards' }, ...cards)),
    );
    return () => {};
  };
}
