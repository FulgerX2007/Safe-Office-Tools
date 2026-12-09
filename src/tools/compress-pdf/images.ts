import { PDFArray, PDFBool, PDFDict, type PDFDocument, PDFName, PDFNumber, type PDFObject, PDFRawStream, PDFRef, PDFStream } from 'pdf-lib';

/**
 * Why an image is left exactly as it is. Recompressing only what we fully
 * understand keeps the output correct: an untouched image can't break.
 */
export type SkipReason =
  | 'format' // JPX, JBIG2, CCITT, LZW…: no browser decoder, or already compact
  | 'mask' // stencil, soft and colour-key masks (lossy RGB JPEG would break them)
  | 'colorspace' // CMYK, Indexed, Lab, Separation…
  | 'bits' // not 8 bits per component
  | 'decode' // a /Decode array remaps the samples
  | 'small'; // too small to be worth it

export interface Candidate {
  ref: PDFRef;
  stream: PDFRawStream;
  width: number;
  height: number;
  source: 'jpeg' | 'flate';
  components: 1 | 3;
  /** Only for flate: /DecodeParms /Predictor (1 = none). */
  predictor: number;
  /** Gray images come back from the browser as RGB, so their colour space must change. */
  keepColorSpace: boolean;
}

export type Found = { kind: 'candidate'; image: Candidate } | { kind: 'skipped'; reason: SkipReason; ref: PDFRef };

/** Streams below this are left alone: savings would be bytes. */
export const MIN_STREAM_BYTES = 16 * 1024;

const N = (name: string) => PDFName.of(name);

const isName = (o: PDFObject | undefined): o is PDFName => o instanceof PDFName;
const isDict = (o: PDFObject | undefined): o is PDFDict => o instanceof PDFDict;

function single<T extends PDFObject>(doc: PDFDocument, value: PDFObject | undefined, is: (o: PDFObject | undefined) => o is T): T | undefined {
  const resolved = value === undefined ? undefined : doc.context.lookup(value);
  if (is(resolved)) return resolved;
  // Filters and DecodeParms may be one-element arrays.
  if (resolved instanceof PDFArray && resolved.size() === 1) {
    const first = doc.context.lookup(resolved.get(0));
    if (is(first)) return first;
  }
  return undefined;
}

function filterOf(doc: PDFDocument, dict: PDFDict): string | null | 'many' {
  const value = dict.get(N('Filter'));
  if (value === undefined) return null;
  const resolved = doc.context.lookup(value);
  if (resolved instanceof PDFArray && resolved.size() > 1) return 'many';
  return single(doc, value, isName)?.asString() ?? 'many';
}

/** Components of a colour space we can re-encode as JPEG; null otherwise. */
function components(doc: PDFDocument, value: PDFObject | undefined): { n: 1 | 3; device: boolean } | null {
  const cs = value === undefined ? undefined : doc.context.lookup(value);
  if (cs instanceof PDFName) {
    const name = cs.asString();
    if (name === '/DeviceRGB' || name === '/CalRGB') return { n: 3, device: true };
    if (name === '/DeviceGray' || name === '/CalGray') return { n: 1, device: true };
    return null;
  }
  if (cs instanceof PDFArray && cs.size() >= 2) {
    const family = doc.context.lookup(cs.get(0));
    if (!(family instanceof PDFName)) return null;
    const name = family.asString();
    if (name === '/ICCBased') {
      const profile = doc.context.lookup(cs.get(1));
      const n = profile instanceof PDFStream ? profile.dict.lookupMaybe(N('N'), PDFNumber)?.asNumber() : undefined;
      return n === 3 ? { n: 3, device: false } : n === 1 ? { n: 1, device: false } : null;
    }
    if (name === '/CalRGB') return { n: 3, device: true };
    if (name === '/CalGray') return { n: 1, device: true };
  }
  return null;
}

const isImage = (stream: PDFRawStream) => stream.dict.lookupMaybe(N('Subtype'), PDFName) === N('Image');

function classify(doc: PDFDocument, ref: PDFRef, stream: PDFRawStream, softMasks: ReadonlySet<PDFRef>): Found | null {
  const dict = stream.dict;
  if (!isImage(stream)) return null;
  const skip = (reason: SkipReason): Found => ({ kind: 'skipped', reason, ref });

  // A soft mask must stay a 1-component image: an RGB JPEG would break it.
  if (softMasks.has(ref)) return skip('mask');
  if (dict.lookupMaybe(N('ImageMask'), PDFBool)?.asBoolean()) return skip('mask');
  if (doc.context.lookup(dict.get(N('Mask'))) instanceof PDFArray) return skip('mask');

  const filter = filterOf(doc, dict);
  const source = filter === '/DCTDecode' ? 'jpeg' : filter === '/FlateDecode' ? 'flate' : null;
  if (!source) return skip('format');

  const cs = components(doc, dict.get(N('ColorSpace')));
  if (!cs) return skip('colorspace');
  if (dict.lookupMaybe(N('BitsPerComponent'), PDFNumber)?.asNumber() !== 8) return skip('bits');
  if (dict.has(N('Decode'))) return skip('decode');

  let predictor = 1;
  if (source === 'flate') {
    const parms = single(doc, dict.get(N('DecodeParms')), isDict);
    predictor = parms?.lookupMaybe(N('Predictor'), PDFNumber)?.asNumber() ?? 1;
    if (predictor !== 1 && predictor < 10) return skip('format');
    const colors = parms?.lookupMaybe(N('Colors'), PDFNumber)?.asNumber() ?? 1;
    if (predictor >= 10 && colors !== cs.n) return skip('format');
  }

  const width = dict.lookupMaybe(N('Width'), PDFNumber)?.asNumber() ?? 0;
  const height = dict.lookupMaybe(N('Height'), PDFNumber)?.asNumber() ?? 0;
  if (width < 1 || height < 1) return skip('format');
  if (stream.contents.length < MIN_STREAM_BYTES) return skip('small');

  return { kind: 'candidate', image: { ref, stream, width, height, source, components: cs.n, predictor, keepColorSpace: cs.n === 3 } };
}

/** Every image XObject in the document, as a candidate or with the reason to skip it. */
export function findImages(doc: PDFDocument): Found[] {
  const streams = doc.context.enumerateIndirectObjects().filter((entry): entry is [PDFRef, PDFRawStream] => entry[1] instanceof PDFRawStream);
  const softMasks = new Set<PDFRef>();
  for (const [, stream] of streams) {
    const mask = isImage(stream) ? stream.dict.get(N('SMask')) : undefined;
    if (mask instanceof PDFRef) softMasks.add(mask);
  }
  const found: Found[] = [];
  for (const [ref, stream] of streams) {
    const result = classify(doc, ref, stream, softMasks);
    if (result) found.push(result);
  }
  return found;
}

/** Longest side, in pixels, that the largest page can show at `dpi`. */
export function maxLongSide(doc: PDFDocument, dpi: number): number {
  const longest = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())));
  return Math.ceil((longest / 72) * dpi);
}

/**
 * Size to re-encode at: never larger than the image, and its long side no
 * larger than what the largest page shows at the target DPI. Exact for scans
 * (one image per page); conservative for smaller pictures.
 */
export function targetSize(width: number, height: number, maxLong: number): { width: number; height: number } {
  const scale = Math.min(1, maxLong / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
