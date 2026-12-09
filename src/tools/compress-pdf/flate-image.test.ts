import { zlibSync, deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeFlatePixels, unpredictPng } from './flate-image';

/** PNG-filter rows with the given per-row filter types (reference encoder). */
function filterRows(pixels: Uint8Array, width: number, height: number, bpp: number, types: number[]): Uint8Array {
  const stride = width * bpp;
  const out = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const type = types[y % types.length]!;
    out[y * (stride + 1)] = type;
    for (let x = 0; x < stride; x++) {
      const cur = pixels[y * stride + x]!;
      const left = x >= bpp ? pixels[y * stride + x - bpp]! : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const ul = y > 0 && x >= bpp ? pixels[(y - 1) * stride + x - bpp]! : 0;
      const p = left + up - ul;
      const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - ul);
      const paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
      const pred = [0, left, up, (left + up) >> 1, paeth][type]!;
      out[y * (stride + 1) + 1 + x] = (cur - pred) & 0xff;
    }
  }
  return out;
}

const pixels = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + (i >> 3) * 11) & 0xff);

describe('unpredictPng', () => {
  it('undoes all five filter types', () => {
    const w = 7, h = 10, bpp = 3;
    const px = pixels(w * h * bpp);
    expect(unpredictPng(filterRows(px, w, h, bpp, [0, 1, 2, 3, 4]), w, h, bpp)).toEqual(px);
  });

  it('rejects unknown filters and short data', () => {
    expect(() => unpredictPng(new Uint8Array([9, 1, 2, 3]), 1, 1, 3)).toThrow(/filter 9/);
    expect(() => unpredictPng(new Uint8Array([0, 1]), 1, 1, 3)).toThrow(/shorter/);
  });
});

describe('decodeFlatePixels', () => {
  it('RGB without predictor', () => {
    const rgba = decodeFlatePixels(zlibSync(new Uint8Array([255, 0, 0, 0, 0, 255])), { width: 2, height: 1, components: 3, predictor: 1 });
    expect([...rgba]).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  });

  it('gray with PNG predictor, raw deflate without a zlib header', () => {
    const gray = new Uint8Array([10, 20, 30, 40]);
    const rgba = decodeFlatePixels(deflateSync(filterRows(gray, 2, 2, 1, [1, 2])), { width: 2, height: 2, components: 1, predictor: 15 });
    expect([...rgba]).toEqual([10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255, 40, 40, 40, 255]);
  });

  it('refuses TIFF predictor and truncated data', () => {
    expect(() => decodeFlatePixels(zlibSync(new Uint8Array(6)), { width: 2, height: 1, components: 3, predictor: 2 })).toThrow(/predictor 2/);
    expect(() => decodeFlatePixels(zlibSync(new Uint8Array(3)), { width: 2, height: 1, components: 3, predictor: 1 })).toThrow(/shorter/);
  });
});
