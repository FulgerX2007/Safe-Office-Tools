import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { buildPdf, ImageError } from './build-pdf';
import { PAGE_SIZES } from './page-layout';

const file = (name: string) => ({ name, file: new Blob([readFileSync(join(process.cwd(), 'e2e/fixtures', name))]) });
const sizes = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getSize());

describe('buildPdf', () => {
  it('one page per image, in order, oriented as the images are seen', async () => {
    const onProgress = vi.fn();
    const pdf = await buildPdf([file('photo-exif6.jpg'), file('landscape.jpg'), file('alpha.png')], { pageSize: 'a4', margin: 'small', onProgress });
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
    const [w, h] = PAGE_SIZES.a4;
    expect(await sizes(pdf)).toEqual([
      { width: w, height: h }, // 60x40 stored, EXIF 6 → seen 40x60 portrait
      { width: h, height: w }, // 80x40 landscape
      { width: w, height: h }, // square → portrait
    ]);
    expect(onProgress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('"image" page size follows the pixels at 96 DPI', async () => {
    const pdf = await buildPdf([file('photo-exif6.jpg')], { pageSize: 'image', margin: 'none' });
    expect(await sizes(pdf)).toEqual([{ width: 30, height: 45 }]);
  });

  it('embeds the JPEG bytes unchanged (no re-compression)', async () => {
    const jpeg = new Uint8Array(readFileSync(join(process.cwd(), 'e2e/fixtures', 'landscape.jpg')));
    const pdf = await buildPdf([file('landscape.jpg')], { pageSize: 'a4', margin: 'none' });
    const haystack = Buffer.from(pdf);
    expect(haystack.indexOf(Buffer.from(jpeg))).toBeGreaterThan(0);
  });

  it('metadata names the app, never the library or the files', async () => {
    const pdf = await buildPdf([file('landscape.jpg')], { pageSize: 'a4', margin: 'none' });
    const doc = await PDFDocument.load(pdf, { updateMetadata: false }); // load() would stamp its own producer
    expect(doc.getProducer()).toBe('Safe Office Tools');
    expect(doc.getCreator()).toBe('Safe Office Tools');
    expect(Buffer.from(pdf).includes('landscape')).toBe(false);
    expect(Buffer.from(pdf).includes('pdf-lib')).toBe(false);
  });

  it.each([
    [{ name: 'notes.jpg', file: new Blob(['plain text']) }, 'unsupported'],
    [{ name: 'zero.jpg', file: new Blob([]) }, 'empty'],
    [{ name: 'broken.jpg', file: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0])]) }, 'corrupt'],
  ] as const)('a bad image names the file: %o → %s', async (source, reason) => {
    const err = await buildPdf([file('landscape.jpg'), source], { pageSize: 'a4', margin: 'none' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ImageError);
    expect((err as ImageError).fileName).toBe(source.name);
    expect((err as ImageError).reason).toBe(reason);
  });

  it('stops when aborted', async () => {
    const ctrl = new AbortController();
    const promise = buildPdf([file('landscape.jpg'), file('alpha.png')], {
      pageSize: 'a4',
      margin: 'none',
      signal: ctrl.signal,
      onProgress: () => ctrl.abort(),
    });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });
});
