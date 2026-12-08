import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountPdfToJpg } from './view';

export const pdfToJpg: Tool = {
  id: 'pdf-to-jpg',
  get title() {
    return t().tools['pdf-to-jpg'].title;
  },
  get description() {
    return t().tools['pdf-to-jpg'].description;
  },
  accepts: ['application/pdf'],
  status: 'ready',
  mount: (el) => mountPdfToJpg(el),
};
