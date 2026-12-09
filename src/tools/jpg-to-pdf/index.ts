import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountJpgToPdf } from './view';

export const jpgToPdf: Tool = {
  id: 'jpg-to-pdf',
  get title() {
    return t().tools['jpg-to-pdf'].title;
  },
  get description() {
    return t().tools['jpg-to-pdf'].description;
  },
  accepts: ['image/jpeg', 'image/png'],
  status: 'ready',
  mount: (el) => mountJpgToPdf(el),
};
