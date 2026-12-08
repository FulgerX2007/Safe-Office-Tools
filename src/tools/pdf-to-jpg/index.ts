import type { Tool } from '../../core/tools';
import { mountPdfToJpg } from './view';

export const pdfToJpg: Tool = {
  id: 'pdf-to-jpg',
  title: 'PDF → JPG',
  description: 'Каждая страница PDF — отдельная картинка JPG. Архивом или по одной.',
  accepts: ['application/pdf'],
  status: 'ready',
  mount: (el) => mountPdfToJpg(el),
};
