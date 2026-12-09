import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountMergePdf } from './view';

export const mergePdf: Tool = {
  id: 'merge-pdf',
  get title() {
    return t().tools['merge-pdf'].title;
  },
  get description() {
    return t().tools['merge-pdf'].description;
  },
  accepts: ['application/pdf'],
  status: 'ready',
  mount: (el) => mountMergePdf(el),
};
