import type { Tool } from '../../core/tools';
import { t } from '../../i18n';
import { mountCropImage } from './view';

export const cropImage: Tool = {
  id: 'crop-image',
  get title() {
    return t().tools['crop-image'].title;
  },
  get description() {
    return t().tools['crop-image'].description;
  },
  accepts: ['image/jpeg', 'image/png', 'image/webp'],
  status: 'ready',
  mount: (el) => mountCropImage(el),
};
