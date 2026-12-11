import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountJpgToPng } from './view';

export const jpgToPng: Tool = {
  id: 'jpg-to-png',
  get title() {
    return t().tools['jpg-to-png'].title;
  },
  get description() {
    return t().tools['jpg-to-png'].description;
  },
  accepts: ['image/jpeg'],
  status: 'ready',
  mount: (el) => mountJpgToPng(el),
};
