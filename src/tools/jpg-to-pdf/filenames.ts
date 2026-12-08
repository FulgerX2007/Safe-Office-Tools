import { safeBaseName } from '../../core/filenames';

const IMAGE_EXTENSIONS = ['jpe?g', 'jfif', 'png'];

/** Named after the first image: "IMG 0042.JPG" → "IMG_0042.pdf". */
export function pdfFileName(firstImageName: string): string {
  return `${safeBaseName(firstImageName, IMAGE_EXTENSIONS, 'images')}.pdf`;
}
