import type { CanvasLimits } from '../pdf-to-jpg/presets';

export type EncodeErrorReason = 'tooLarge' | 'corrupt';

export class EncodeError extends Error {
  readonly reason: EncodeErrorReason;
  constructor(reason: EncodeErrorReason, cause?: unknown) {
    super(`PNG encoding failed: ${reason}`, { cause });
    this.name = 'EncodeError';
    this.reason = reason;
  }
}

/** JPEG in, PNG out. Injected in tests: happy-dom has no image decoder. */
export type PngEncoder = (jpeg: Blob, limits: CanvasLimits) => Promise<Blob>;

export const fitsCanvas = (width: number, height: number, limits: CanvasLimits): boolean => width * height <= limits.maxPixels && Math.max(width, height) <= limits.maxSide;

/**
 * Decode with the browser and re-encode as PNG, all on this device.
 *
 * - EXIF orientation is applied to the pixels: browsers do that by default when
 *   decoding (the reason `compress-pdf/encode.ts` strips APP1). The option is not
 *   passed explicitly: browsers that predate the `'from-image'` value reject it.
 * - Colour is converted to sRGB (the canvas space), so ICC-tagged photos keep their look.
 * - Nothing of the JPEG's metadata (EXIF, GPS, camera, XMP) is copied: the canvas
 *   writes pixels only.
 */
export const encodePng: PngEncoder = async (jpeg, limits) => {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(jpeg);
  } catch (e) {
    throw new EncodeError('corrupt', e);
  }
  try {
    const { width, height } = bitmap;
    if (!fitsCanvas(width, height, limits)) throw new EncodeError('tooLarge');
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      try {
        return await canvas.convertToBlob({ type: 'image/png' });
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new EncodeError('tooLarge'))), 'image/png'));
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
};
