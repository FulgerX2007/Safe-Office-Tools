import type { NamedBlob } from '../../core/download';
import { createZipBuilder, type ZipBuilder } from '../../core/zip';
import type { CanvasLimits } from '../pdf-to-jpg/presets';
import { encodePng, EncodeError, type EncodeErrorReason, type PngEncoder } from './encode';
import { pngFileNames, zipFileName } from './filenames';

export interface SourceImage {
  name: string;
  file: Blob;
}

export interface ConvertOptions {
  output: 'zip' | 'files';
  limits: CanvasLimits;
  signal?: AbortSignal;
  /** Images finished so far, out of `total`. */
  onProgress?: (done: number, total: number) => void;
  /** Injected in tests. */
  encode?: PngEncoder;
  createZip?: () => ZipBuilder;
}

export type ConvertResult = { kind: 'zip'; file: NamedBlob } | { kind: 'files'; files: NamedBlob[] };

/** Names the image that could not be converted. */
export class ImageConvertError extends Error {
  readonly fileName: string;
  readonly reason: EncodeErrorReason;
  constructor(fileName: string, cause: unknown) {
    super(`Could not convert ${fileName}`, { cause });
    this.name = 'ImageConvertError';
    this.fileName = fileName;
    this.reason = cause instanceof EncodeError ? cause.reason : 'corrupt';
  }
}

const isAbort = (e: unknown) => (e as { name?: string } | null)?.name === 'AbortError';
const abortError = () => new DOMException('Conversion cancelled', 'AbortError');

/** One image at a time, so only one decoded bitmap is in memory. */
export async function convertToPng(images: readonly SourceImage[], opts: ConvertOptions): Promise<ConvertResult> {
  if (images.length === 0) throw new Error('No images');
  const encode = opts.encode ?? encodePng;
  const zip = opts.output === 'zip' ? (opts.createZip ?? createZipBuilder)() : null;
  const names = pngFileNames(images.map((img) => img.name));
  const files: NamedBlob[] = [];
  const total = images.length;

  try {
    for (const [i, image] of images.entries()) {
      if (opts.signal?.aborted) throw abortError();
      opts.onProgress?.(i, total);
      let png: Blob;
      try {
        png = await encode(image.file, opts.limits);
      } catch (e) {
        throw isAbort(e) ? e : new ImageConvertError(image.name, e);
      }
      if (zip) await zip.add(names[i]!, png);
      else files.push({ name: names[i]!, blob: png });
    }
    if (opts.signal?.aborted) throw abortError();
    const result: ConvertResult = zip ? { kind: 'zip', file: { name: zipFileName(images[0]!.name), blob: await zip.finish() } } : { kind: 'files', files };
    opts.onProgress?.(total, total);
    return result;
  } catch (e) {
    // Drop everything produced so far; the garbage collector frees it.
    files.length = 0;
    throw e;
  }
}
