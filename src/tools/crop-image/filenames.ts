import { safeBaseName } from '../../core/filenames';
import type { OutputType } from './encode';

const IMAGE_EXTENSIONS = ['jpe?g', 'jfif', 'png', 'webp'];

/** "IMG 0042.JPG" → "IMG_0042_crop.jpg"; a PNG or WebP → "…_crop.png". */
export function croppedFileName(imageName: string, type: OutputType): string {
  return `${safeBaseName(imageName, IMAGE_EXTENSIONS, 'image')}_crop.${type === 'image/jpeg' ? 'jpg' : 'png'}`;
}
