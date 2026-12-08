import type { Orientation } from './image-info';

export type PageSizeId = 'a4' | 'letter' | 'image';
export type MarginId = 'none' | 'small' | 'large';

const MM = 72 / 25.4;

/** Portrait sizes in PDF points (1/72 inch). */
export const PAGE_SIZES: Record<Exclude<PageSizeId, 'image'>, readonly [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

export const MARGINS: Record<MarginId, number> = { none: 0, small: 10 * MM, large: 20 * MM };

/** "Page as large as the image": pixels are taken at screen density. */
export const IMAGE_DPI = 96;

export const DEFAULT_PAGE_SIZE: PageSizeId = 'a4';
export const DEFAULT_MARGIN: MarginId = 'small';

/** Size as the image is meant to be seen: orientations 5–8 swap width and height. */
export function displaySize(width: number, height: number, orientation: Orientation): [number, number] {
  return orientation >= 5 ? [height, width] : [width, height];
}

export interface Placement {
  pageWidth: number;
  pageHeight: number;
  /** Where the (displayed) image goes, in points, from the bottom-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A4/Letter: the page turns landscape for a landscape image, and the image is
 * scaled to fit inside the margins and centred. "image": the page is the image
 * at 96 DPI plus margins.
 */
export function placeImage(imageWidth: number, imageHeight: number, pageSize: PageSizeId, margin: MarginId): Placement {
  const m = MARGINS[margin];
  if (pageSize === 'image') {
    const width = (imageWidth * 72) / IMAGE_DPI;
    const height = (imageHeight * 72) / IMAGE_DPI;
    return { pageWidth: width + 2 * m, pageHeight: height + 2 * m, x: m, y: m, width, height };
  }
  const [short, long] = PAGE_SIZES[pageSize];
  const landscape = imageWidth > imageHeight;
  const pageWidth = landscape ? long : short;
  const pageHeight = landscape ? short : long;
  const scale = Math.min((pageWidth - 2 * m) / imageWidth, (pageHeight - 2 * m) / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { pageWidth, pageHeight, x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height };
}

export type Matrix = [number, number, number, number, number, number];

/**
 * PDF `cm` matrix that draws an image XObject (the unit square, stored top row
 * at y = 1) into the rectangle, turned the way EXIF `orientation` says it is
 * meant to be seen.
 */
export function orientationMatrix(orientation: Orientation, r: { x: number; y: number; width: number; height: number }): Matrix {
  const { x, y, width: w, height: h } = r;
  switch (orientation) {
    case 2: // mirrored horizontally
      return [-w, 0, 0, h, x + w, y];
    case 3: // rotated 180°
      return [-w, 0, 0, -h, x + w, y + h];
    case 4: // mirrored vertically
      return [w, 0, 0, -h, x, y + h];
    case 5: // transposed
      return [0, -h, -w, 0, x + w, y + h];
    case 6: // rotate 90° clockwise to view
      return [0, -h, w, 0, x, y + h];
    case 7: // transversed
      return [0, h, w, 0, x, y];
    case 8: // rotate 90° counter-clockwise to view
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}
