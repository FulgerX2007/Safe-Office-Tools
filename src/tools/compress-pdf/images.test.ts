import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { findImages, MIN_STREAM_BYTES } from './images';

type Dict = Record<string, unknown>;
const BIG = new Uint8Array(MIN_STREAM_BYTES + 1);

/** A document with one image XObject built from `dict` (plus anything `extra` registers). */
async function classifyOne(dict: Dict, opts: { contents?: Uint8Array; extra?: (doc: PDFDocument) => Dict } = {}) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([100, 100]);
  const more = opts.extra?.(doc) ?? {};
  const stream = doc.context.stream(opts.contents ?? BIG, { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode', ...dict, ...more });
  const ref = doc.context.register(stream);
  const found = findImages(doc).find((f) => (f.kind === 'candidate' ? f.image.ref : f.ref) === ref)!;
  return found.kind === 'candidate' ? { candidate: found.image } : { skipped: found.reason };
}

describe('findImages: what is safe to re-encode', () => {
  it.each([
    ['plain RGB JPEG', {}, 'jpeg', 3],
    ['gray JPEG', { ColorSpace: 'DeviceGray' }, 'jpeg', 1],
    ['CalRGB', { ColorSpace: 'CalRGB' }, 'jpeg', 3],
    ['Flate in a one-element filter array', { Filter: ['FlateDecode'] }, 'flate', 3],
  ] as const)('%s → candidate', async (_name, dict, source, components) => {
    const { candidate } = await classifyOne(dict);
    expect(candidate).toMatchObject({ source, components, predictor: 1 });
  });

  it('ICCBased RGB keeps its colour space; ICCBased gray does not', async () => {
    const icc = (n: number) => (doc: PDFDocument) => ({ ColorSpace: ['ICCBased', doc.context.register(doc.context.stream(new Uint8Array(4), { N: n }))] });
    expect((await classifyOne({}, { extra: icc(3) })).candidate).toMatchObject({ components: 3, keepColorSpace: true });
    expect((await classifyOne({}, { extra: icc(1) })).candidate).toMatchObject({ components: 1, keepColorSpace: false });
    expect((await classifyOne({}, { extra: icc(4) })).skipped).toBe('colorspace');
  });

  it('Flate with a PNG predictor whose Colors match', async () => {
    const { candidate } = await classifyOne({ Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Colors: 3, Columns: 10 } });
    expect(candidate).toMatchObject({ source: 'flate', predictor: 12 });
  });

  it.each([
    ['stencil mask', { ImageMask: true }, 'mask'],
    ['colour-key mask', { Mask: [0, 10, 0, 10, 0, 10] }, 'mask'],
    ['Decode array', { Decode: [1, 0, 1, 0, 1, 0] }, 'decode'],
    ['16 bits', { BitsPerComponent: 16 }, 'bits'],
    ['CMYK', { ColorSpace: 'DeviceCMYK' }, 'colorspace'],
    ['Indexed', { ColorSpace: ['Indexed', 'DeviceRGB', 1, '<000000FFFFFF>'] }, 'colorspace'],
    ['Separation', { ColorSpace: ['Separation', 'Spot', 'DeviceCMYK', 0] }, 'colorspace'],
    ['JPEG 2000', { Filter: 'JPXDecode' }, 'format'],
    ['JBIG2', { Filter: 'JBIG2Decode' }, 'format'],
    ['two filters', { Filter: ['ASCII85Decode', 'DCTDecode'] }, 'format'],
    ['no filter', { Filter: undefined }, 'format'],
    ['TIFF predictor', { Filter: 'FlateDecode', DecodeParms: { Predictor: 2 } }, 'format'],
    ['predictor colours ≠ colour space', { Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 1 } }, 'format'],
    ['zero size', { Width: 0 }, 'format'],
  ] as const)('%s → skipped (%s)', async (_name, dict, reason) => {
    expect((await classifyOne(dict as Dict)).skipped).toBe(reason);
  });

  it('small streams are not worth it', async () => {
    expect((await classifyOne({}, { contents: new Uint8Array(100) })).skipped).toBe('small');
  });

  it('a soft mask is never re-encoded, even when it looks like a normal image', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage([100, 100]);
    const mask = doc.context.register(doc.context.stream(BIG, { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: 'DeviceGray', Filter: 'DCTDecode' }));
    doc.context.register(doc.context.stream(BIG, { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode', SMask: mask }));
    const found = findImages(doc).map((f) => (f.kind === 'candidate' ? 'candidate' : f.reason));
    expect(found.sort()).toEqual(['candidate', 'mask']);
  });

  it('ignores streams that are not images', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.context.register(doc.context.stream(BIG, { Type: 'XObject', Subtype: 'Form' }));
    expect(findImages(doc)).toEqual([]);
  });
});
