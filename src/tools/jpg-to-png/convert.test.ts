import { describe, expect, it, vi } from 'vitest';
import type { ZipBuilder } from '../../core/zip';
import { canvasLimits } from '../pdf-to-jpg/presets';
import { convertToPng, ImageConvertError, type ConvertOptions, type SourceImage } from './convert';
import { EncodeError, fitsCanvas, type PngEncoder } from './encode';

const images = (...names: string[]): SourceImage[] => names.map((name) => ({ name, file: new Blob([`jpeg:${name}`], { type: 'image/jpeg' }) }));
const limits = canvasLimits('Linux', 0);

function setup(overrides: Partial<ConvertOptions> = {}) {
  const encode = vi.fn<PngEncoder>(async (jpeg) => new Blob([`png:${await jpeg.text()}`], { type: 'image/png' }));
  const added: string[] = [];
  const zip: ZipBuilder = {
    add: vi.fn(async (name: string) => void added.push(name)),
    finish: vi.fn(async () => new Blob(['zip'], { type: 'application/zip' })),
  };
  const opts: ConvertOptions = { output: 'zip', limits, encode, createZip: () => zip, ...overrides };
  return { opts, encode, zip, added };
}

describe('convertToPng', () => {
  it('encodes the images in order into a ZIP named after the first one', async () => {
    const s = setup();
    const r = await convertToPng(images('b.jpg', 'a.jpg', 'b.JPG'), s.opts);
    expect(s.added).toEqual(['b.png', 'a.png', 'b_2.png']);
    expect(s.encode.mock.calls.map((c) => c[1])).toEqual([limits, limits, limits]);
    expect(r).toMatchObject({ kind: 'zip', file: { name: 'b_png.zip' } });
  });

  it('returns separate PNG files in "files" mode', async () => {
    const s = setup({ output: 'files' });
    const r = await convertToPng(images('IMG 1.jpg', 'IMG 2.jpg'), s.opts);
    if (r.kind !== 'files') throw new Error('expected files');
    expect(r.files.map((f) => f.name)).toEqual(['IMG_1.png', 'IMG_2.png']);
    expect(await r.files[1]!.blob.text()).toBe('png:jpeg:IMG 2.jpg');
    expect(s.zip.add).not.toHaveBeenCalled();
  });

  it('reports progress before each image and at the end', async () => {
    const onProgress = vi.fn();
    await convertToPng(images('a.jpg', 'b.jpg'), setup({ onProgress }).opts);
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
  });

  it('names the image that failed and keeps the reason', async () => {
    const encode = vi.fn<PngEncoder>(async (jpeg) => {
      if ((await jpeg.text()).includes('huge')) throw new EncodeError('tooLarge');
      return new Blob(['png']);
    });
    const err = await convertToPng(images('ok.jpg', 'huge.jpg'), setup({ encode }).opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ImageConvertError);
    expect(err).toMatchObject({ fileName: 'huge.jpg', reason: 'tooLarge' });
  });

  it('an unknown failure counts as a damaged file', async () => {
    const encode = vi.fn<PngEncoder>(async () => Promise.reject(new Error('decode')));
    await expect(convertToPng(images('x.jpg'), setup({ encode }).opts)).rejects.toMatchObject({ fileName: 'x.jpg', reason: 'corrupt' });
  });

  it('stops when the signal aborts and never finishes the ZIP', async () => {
    const ctrl = new AbortController();
    const s = setup({ signal: ctrl.signal });
    s.encode.mockImplementationOnce(async () => {
      ctrl.abort();
      return new Blob(['png']);
    });
    await expect(convertToPng(images('a.jpg', 'b.jpg'), s.opts)).rejects.toMatchObject({ name: 'AbortError' });
    expect(s.encode).toHaveBeenCalledTimes(1);
    expect(s.zip.finish).not.toHaveBeenCalled();
  });

  it('passes an AbortError from the encoder through unchanged', async () => {
    const encode = vi.fn<PngEncoder>(async () => Promise.reject(new DOMException('x', 'AbortError')));
    await expect(convertToPng(images('a.jpg'), setup({ encode }).opts)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('refuses an empty list', async () => {
    await expect(convertToPng([], setup().opts)).rejects.toThrow();
  });
});

describe('fitsCanvas', () => {
  it('checks both the area and the longest side', () => {
    const ios = canvasLimits('iPhone', 5);
    expect(fitsCanvas(4096, 4096, ios)).toBe(true);
    expect(fitsCanvas(4097, 4096, ios)).toBe(false);
    expect(fitsCanvas(16_384, 100, limits)).toBe(true);
    expect(fitsCanvas(16_385, 100, limits)).toBe(false);
  });
});
