import type { Tool } from '../../core/tools';
import { h } from '../../ui/dom';

export const pdfToJpg: Tool = {
  id: 'pdf-to-jpg',
  title: 'PDF → JPG',
  description: 'Каждая страница PDF — отдельная картинка JPG. Архивом или по одной.',
  accepts: ['application/pdf'],
  status: 'ready',
  // The real UI arrives in Task 10.
  mount: (el) => {
    el.replaceChildren(h('h1', {}, 'PDF в JPG'));
    return () => {};
  },
};
