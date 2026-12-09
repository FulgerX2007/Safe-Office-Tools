/** What the browser decodes: JPEG bytes as they are, or raw pixels from a Flate image. */
export type ImageSource = { kind: 'jpeg'; bytes: Uint8Array } | { kind: 'pixels'; rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

export type Encoder = (source: ImageSource, width: number, height: number, quality: number) => Promise<Uint8Array>;

/**
 * Drop APP1 (EXIF/XMP) segments. PDF viewers ignore EXIF orientation, but the
 * browser's decoder would apply it and turn the picture.
 */
export function stripApp1(jpeg: Uint8Array): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  const parts: Uint8Array[] = [jpeg.subarray(0, 2)];
  let i = 2;
  let stripped = false;
  while (i + 4 <= jpeg.length && jpeg[i] === 0xff) {
    const marker = jpeg[i + 1]!;
    if (marker === 0xda || marker === 0xd9) break; // image data follows: copy the rest
    const length = (jpeg[i + 2]! << 8) | jpeg[i + 3]!;
    if (length < 2) break;
    const next = i + 2 + length;
    if (marker === 0xe1) stripped = true;
    else parts.push(jpeg.subarray(i, next));
    i = next;
  }
  if (!stripped) return jpeg;
  parts.push(jpeg.subarray(i));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Decode, resize (high quality) and re-encode as JPEG, all in the browser. */
export const encodeJpeg: Encoder = async (source, width, height, quality) => {
  const resize: ImageBitmapOptions = { resizeWidth: width, resizeHeight: height, resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  const bitmap =
    source.kind === 'jpeg'
      ? await createImageBitmap(new Blob([stripApp1(source.bytes) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), resize)
      : await createImageBitmap(new ImageData(source.rgba, source.width, source.height), resize);
  try {
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      return new Uint8Array(await blob.arrayBuffer());
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('JPEG encoding failed'))), 'image/jpeg', quality));
    canvas.width = canvas.height = 0;
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
};
