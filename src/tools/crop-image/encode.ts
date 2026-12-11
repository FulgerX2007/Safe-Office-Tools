import type { CanvasLimits } from '../pdf-to-jpg/presets';
import type { Rect } from './geometry';

export type InputKind = 'jpeg' | 'png' | 'webp';
export type OutputType = 'image/jpeg' | 'image/png';

/** JPEG stays JPEG; PNG and WebP (which may be transparent) become PNG. Safari cannot encode WebP. */
export const outputTypeFor = (kind: InputKind): OutputType => (kind === 'jpeg' ? 'image/jpeg' : 'image/png');

/** Close to the original for a re-encode, without the size jump of 1.0. */
export const JPEG_QUALITY = 0.92;

export type CropErrorReason = 'tooLarge' | 'corrupt';

export class CropError extends Error {
  readonly reason: CropErrorReason;
  constructor(reason: CropErrorReason, cause?: unknown) {
    super(`Image crop failed: ${reason}`, { cause });
    this.name = 'CropError';
    this.reason = reason;
  }
}

/** By content, not by name or MIME type. */
export function sniffInput(bytes: Uint8Array): InputKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

export const fitsCanvas = (width: number, height: number, limits: CanvasLimits): boolean => width * height <= limits.maxPixels && Math.max(width, height) <= limits.maxSide;

/**
 * Decoded by the browser, with EXIF orientation applied (the browser default),
 * so the picture is shown and cropped the way it looks. Injected in tests.
 */
export type Decoder = (file: Blob) => Promise<ImageBitmap>;

export const decodeImage: Decoder = async (file) => {
  try {
    return await createImageBitmap(file);
  } catch (e) {
    throw new CropError('corrupt', e);
  }
};

export type Cropper = (source: ImageBitmap, rect: Rect, type: OutputType, limits: CanvasLimits) => Promise<Blob>;

/**
 * Draw `rect` of the decoded image on a canvas of the same size and encode it.
 * The canvas writes pixels only: no EXIF, GPS or camera data reaches the result.
 */
export const cropToBlob: Cropper = async (source, rect, type, limits) => {
  const { x, y, width, height } = rect;
  if (!fitsCanvas(width, height, limits)) throw new CropError('tooLarge');
  const quality = type === 'image/jpeg' ? JPEG_QUALITY : undefined;
  if (typeof OffscreenCanvas === 'function') {
    const canvas = new OffscreenCanvas(width, height);
    try {
      canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height);
      return await canvas.convertToBlob({ type, quality });
    } catch (e) {
      throw new CropError('tooLarge', e);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    canvas.getContext('2d')!.drawImage(source, x, y, width, height, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new CropError('tooLarge'))), type, quality));
  } finally {
    canvas.width = canvas.height = 0;
  }
};
