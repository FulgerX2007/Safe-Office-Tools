import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountCompressPdf } from './view';

export const compressPdf: Tool = {
  id: 'compress-pdf',
  get title() {
    return t().tools['compress-pdf'].title;
  },
  get description() {
    return t().tools['compress-pdf'].description;
  },
  accepts: ['application/pdf'],
  status: 'ready',
  mount: (el) => mountCompressPdf(el),
};
