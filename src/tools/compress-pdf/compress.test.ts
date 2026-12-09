import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zlibSync } from 'fflate';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { PdfLoadError } from '../../core/pdf-load';
import { analyzePdf, compressedFileName, compressPdf } from './compress';
import type { Encoder, ImageSource } from './encode';
import { findImages, maxLongSide, targetSize } from './images';

const bytes = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'e2e/fixtures', name)));
const file = (name: string) => new Blob([bytes(name)]);
const load = (b: Uint8Array) => PDFDocument.load(b, { updateMetadata: false });

/** Image XObjects of a document: ref → {filter, width, height, colorSpace, length}. */
async function imagesOf(b: Uint8Array) {
  const doc = await load(b);
  const out: Record<string, { filter: string; width: number; height: number; colorSpace: string; length: number; contents: Uint8Array }> = {};
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || o.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    out[ref.toString()] = {
      filter: String(o.dict.get(PDFName.of('Filter'))),
      width: Number(String(o.dict.get(PDFName.of('Width')))),
      height: Number(String(o.dict.get(PDFName.of('Height')))),
      colorSpace: String(o.dict.get(PDFName.of('ColorSpace'))),
      length: o.contents.length,
      contents: o.contents,
    };
  }
  return out;
}

/** Stand-in for the browser encoder: a tiny "JPEG" and a record of what it was asked. */
function fakeEncoder(size = 1000) {
  const calls: { kind: ImageSource['kind']; width: number; height: number; quality: number; source: ImageSource }[] = [];
  const encode = vi.fn<Encoder>(async (source, width, height, quality) => {
    calls.push({ kind: source.kind, width, height, quality, source });
    return new Uint8Array(size).fill(0xab);
  });
  return { encode, calls };
}

describe('findImages', () => {
  it('picks JPEG and Flate RGB photos; leaves CMYK and soft masks alone', async () => {
    const doc = await load(bytes('photos.pdf'));
    const found = findImages(doc);
    const candidates = found.flatMap((f) => (f.kind === 'candidate' ? [`${f.image.ref} ${f.image.source} ${f.image.width}x${f.image.height} p${f.image.predictor}`] : []));
    expect(candidates).toEqual(['6 0 R jpeg 1000x1400 p1', '9 0 R flate 600x800 p15', '14 0 R flate 300x300 p1']);
    const skipped = found.flatMap((f) => (f.kind === 'skipped' ? [`${f.ref} ${f.reason}`] : []));
    expect(skipped).toEqual(['13 0 R colorspace', '15 0 R mask']);
  });

  it('documents without images have nothing to do', async () => {
    expect(findImages(await load(bytes('sample-3p.pdf')))).toEqual([]);
  });
});

describe('sizing', () => {
  it('caps the long side at what the largest page shows at the DPI', async () => {
    const doc = await load(bytes('photos.pdf'));
    expect(maxLongSide(doc, 100)).toBe(1170); // A4 long side 11.69 in
    expect(targetSize(1000, 1400, 1170)).toEqual({ width: 836, height: 1170 });
    expect(targetSize(600, 800, 1170)).toEqual({ width: 600, height: 800 }); // never upscaled
  });
});

describe('compressPdf', () => {
  it('re-encodes the candidates at the target size and rewrites their dictionaries', async () => {
    const { encode, calls } = fakeEncoder();
    const onProgress = vi.fn();
    const result = await compressPdf(file('photos.pdf'), { dpi: 100, quality: 0.6, onProgress }, encode);
    expect(calls.map((c) => `${c.kind} ${c.width}x${c.height} q${c.quality}`)).toEqual(['jpeg 836x1170 q0.6', 'pixels 600x800 q0.6', 'pixels 300x300 q0.6']);
    // Flate pixels were decoded (predictor undone) into opaque RGBA.
    const pixels = calls[1]!.source as Extract<ImageSource, { kind: 'pixels' }>;
    expect(pixels.rgba.length).toBe(600 * 800 * 4);
    expect(pixels.rgba[3]).toBe(255);
    expect(onProgress.mock.calls.at(-1)).toEqual([3, 3]);

    const before = await imagesOf(bytes('photos.pdf'));
    const after = await imagesOf(result.bytes);
    expect(after['6 0 R']).toMatchObject({ filter: '/DCTDecode', width: 836, height: 1170, length: 1000, colorSpace: '/DeviceRGB' });
    expect(after['9 0 R']).toMatchObject({ filter: '/DCTDecode', width: 600, height: 800, length: 1000 });
    // Untouched: the CMYK JPEG and the soft mask, byte for byte.
    expect(after['13 0 R']!.contents).toEqual(before['13 0 R']!.contents);
    expect(after['15 0 R']!.contents).toEqual(before['15 0 R']!.contents);

    expect(result.images).toEqual({ total: 5, recompressed: 3, kept: 2 });
    expect(result.skipped).toEqual({ colorspace: 1, mask: 1 });
    expect(result.before).toBe(bytes('photos.pdf').length);
    expect(result.after).toBe(result.bytes.length);
    expect(result.after).toBeLessThan(result.before / 2);
  });

  it('keeps text, pages and metadata', async () => {
    const { encode } = fakeEncoder();
    const result = await compressPdf(file('photos.pdf'), { dpi: 150, quality: 0.75 }, encode);
    const doc = await load(result.bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toBe('Photos');
    expect(doc.getProducer()).not.toMatch(/pdf-lib/);
  });

  it('keeps an image when the new one is not clearly smaller', async () => {
    const { encode } = fakeEncoder(10_000_000);
    const result = await compressPdf(file('photos.pdf'), { dpi: 100, quality: 0.6 }, encode);
    expect(result.images.recompressed).toBe(0);
    expect(result.skipped.noGain).toBe(3);
    const after = await imagesOf(result.bytes);
    expect(after['6 0 R']!.contents).toEqual((await imagesOf(bytes('photos.pdf')))['6 0 R']!.contents);
  });

  it('keeps an image the browser cannot decode, and goes on', async () => {
    let n = 0;
    const encode = vi.fn<Encoder>(async () => {
      if (n++ === 0) throw new Error('decode failed');
      return new Uint8Array(1000);
    });
    const result = await compressPdf(file('photos.pdf'), { dpi: 100, quality: 0.6 }, encode);
    expect(result.skipped.failed).toBe(1);
    expect(result.images.recompressed).toBe(2);
  });

  async function grayPdf(contents: Uint8Array) {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([200, 200]);
    const gray = doc.context.stream(contents, { Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
    page.node.newXObject('Image', doc.context.register(gray));
    return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>]);
  }

  it('a gray Flate image becomes an RGB JPEG (the browser encodes RGB)', async () => {
    const noise = Uint8Array.from({ length: 200 * 200 }, (_, i) => (i * 7919) & 0xff);
    const result = await compressPdf(await grayPdf(zlibSync(noise, { level: 0 })), { dpi: 100, quality: 0.6 }, fakeEncoder().encode);
    expect(result.images.recompressed).toBe(1);
    const [image] = Object.values(await imagesOf(result.bytes));
    expect(image).toMatchObject({ filter: '/DCTDecode', colorSpace: '/DeviceRGB' });
  });

  it('a Flate image with broken data is kept as it is', async () => {
    const result = await compressPdf(await grayPdf(new Uint8Array(20_000).fill(7)), { dpi: 100, quality: 0.6 }, fakeEncoder().encode);
    expect(result.skipped.failed).toBe(1);
    expect(Object.values(await imagesOf(result.bytes))[0]).toMatchObject({ filter: '/FlateDecode', colorSpace: '/DeviceGray' });
  });

  it('stops when aborted', async () => {
    const ctrl = new AbortController();
    const { encode } = fakeEncoder();
    const promise = compressPdf(file('photos.pdf'), { dpi: 100, quality: 0.6, signal: ctrl.signal, onProgress: () => ctrl.abort() }, encode);
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it.each([
    ['protected.pdf', 'encrypted'],
    ['not-a-pdf.pdf', 'corrupt'],
    ['landscape.jpg', 'notPdf'],
    ['empty.pdf', 'empty'],
  ])('%s → %s', async (name, reason) => {
    const err = await compressPdf(file(name), { dpi: 100, quality: 0.6 }, fakeEncoder().encode).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PdfLoadError);
    expect((err as PdfLoadError).reason).toBe(reason);
  });
});

describe('analyzePdf', () => {
  it('pages and images to recompress', async () => {
    expect(await analyzePdf(file('photos.pdf'))).toEqual({ pages: 3, candidates: 3 });
    expect(await analyzePdf(file('sample-3p.pdf'))).toEqual({ pages: 3, candidates: 0 });
  });
});

describe('compressedFileName', () => {
  it.each([
    ['Отчёт 2026.pdf', 'Отчёт_2026_compressed.pdf'],
    ['scan.PDF', 'scan_compressed.pdf'],
  ])('%s → %s', (input, expected) => expect(compressedFileName(input)).toBe(expected));
});
