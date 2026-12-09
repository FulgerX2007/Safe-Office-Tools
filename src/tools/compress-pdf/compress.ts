import { PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { safeBaseName } from '../../core/filenames';
import { loadPdfDocument } from '../../core/pdf-load';
import { encodeJpeg, type Encoder, type ImageSource } from './encode';
import { decodeFlatePixels } from './flate-image';
import { findImages, maxLongSide, targetSize, type Candidate, type SkipReason } from './images';

export type PresetId = 'strong' | 'balanced' | 'light';

export interface Preset {
  id: PresetId;
  dpi: number;
  quality: number;
}

export const PRESETS: readonly Preset[] = [
  { id: 'strong', dpi: 100, quality: 0.6 },
  { id: 'balanced', dpi: 150, quality: 0.75 },
  { id: 'light', dpi: 200, quality: 0.85 },
];
export const DEFAULT_PRESET: PresetId = 'balanced';

/** A new image must save at least this share of the old stream to replace it. */
const MIN_GAIN = 0.05;

export interface CompressOptions {
  dpi: number;
  quality: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export interface CompressResult {
  bytes: Uint8Array;
  before: number;
  after: number;
  /** Images found / re-encoded smaller / left as they were. */
  images: { total: number; recompressed: number; kept: number };
  skipped: Partial<Record<SkipReason | 'noGain' | 'failed', number>>;
}

const abortError = () => new DOMException('Compression cancelled', 'AbortError');
const N = (name: string) => PDFName.of(name);

function sourceOf(image: Candidate): ImageSource {
  const data = image.stream.contents;
  if (image.source === 'jpeg') return { kind: 'jpeg', bytes: data };
  const rgba = decodeFlatePixels(data, { width: image.width, height: image.height, components: image.components, predictor: image.predictor });
  return { kind: 'pixels', rgba, width: image.width, height: image.height };
}

/** The same image dictionary, now describing an 8-bit JPEG of the new size. */
function jpegStream(image: Candidate, jpeg: Uint8Array, width: number, height: number): PDFRawStream {
  const dict = image.stream.dict.clone();
  dict.set(N('Filter'), N('DCTDecode'));
  dict.delete(N('DecodeParms'));
  dict.set(N('Width'), PDFNumber.of(width));
  dict.set(N('Height'), PDFNumber.of(height));
  dict.set(N('BitsPerComponent'), PDFNumber.of(8));
  // The browser returns gray pictures as RGB JPEGs.
  if (!image.keepColorSpace) dict.set(N('ColorSpace'), N('DeviceRGB'));
  return PDFRawStream.of(dict, jpeg);
}

/**
 * Re-encodes the photos and scans inside a PDF as smaller JPEGs. Text, fonts,
 * vector graphics, links, forms and metadata are left exactly as they were;
 * so are images we don't fully understand (see SkipReason).
 */
export async function compressPdf(file: Blob, opts: CompressOptions, encode: Encoder = encodeJpeg): Promise<CompressResult> {
  const doc = await loadPdfDocument(file);
  const found = findImages(doc);
  const candidates = found.flatMap((f) => (f.kind === 'candidate' ? [f.image] : []));
  const skipped: CompressResult['skipped'] = {};
  const bump = (reason: keyof CompressResult['skipped']) => (skipped[reason] = (skipped[reason] ?? 0) + 1);
  for (const f of found) if (f.kind === 'skipped') bump(f.reason);

  const maxLong = maxLongSide(doc, opts.dpi);
  let recompressed = 0;
  for (const [i, image] of candidates.entries()) {
    if (opts.signal?.aborted) throw abortError();
    const size = targetSize(image.width, image.height, maxLong);
    try {
      const jpeg = await encode(sourceOf(image), size.width, size.height, opts.quality);
      if (jpeg.length <= image.stream.contents.length * (1 - MIN_GAIN)) {
        doc.context.assign(image.ref, jpegStream(image, jpeg, size.width, size.height));
        recompressed++;
      } else bump('noGain');
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') throw e;
      bump('failed'); // e.g. a JPEG the browser can't decode: keep the original
    }
    opts.onProgress?.(i + 1, candidates.length);
  }

  if (opts.signal?.aborted) throw abortError();
  // updateFieldAppearances: false — leave form fields exactly as they were.
  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return {
    bytes,
    before: file.size,
    after: bytes.length,
    images: { total: found.length, recompressed, kept: found.length - recompressed },
    skipped,
  };
}

export interface Analysis {
  pages: number;
  /** Images that compressPdf will try to re-encode. */
  candidates: number;
}

/** Shown as soon as a file is opened: what there is to gain. */
export async function analyzePdf(file: Blob): Promise<Analysis> {
  const doc = await loadPdfDocument(file);
  const candidates = findImages(doc).filter((f) => f.kind === 'candidate').length;
  return { pages: doc.getPageCount(), candidates };
}

/** "Отчёт 2026.pdf" → "Отчёт_2026_compressed.pdf". */
export function compressedFileName(name: string): string {
  return `${safeBaseName(name, ['pdf'])}_compressed.pdf`;
}
