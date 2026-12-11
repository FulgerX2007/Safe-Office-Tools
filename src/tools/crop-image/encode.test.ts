import { describe, expect, it } from 'vitest';
import { canvasLimits } from '../pdf-to-jpg/presets';
import { cropToBlob, CropError, fitsCanvas, outputTypeFor, sniffInput } from './encode';
import { croppedFileName } from './filenames';
import { ratioValue } from './ratios';

const bytes = (...v: (number | string)[]) => new Uint8Array(v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe('sniffInput', () => {
  it('knows JPEG, PNG and WebP by content', () => {
    expect(sniffInput(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(sniffInput(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
    expect(sniffInput(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('webp');
  });
  it('refuses anything else', () => {
    expect(sniffInput(bytes('hello'))).toBeNull();
    expect(sniffInput(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBeNull();
    expect(sniffInput(bytes('GIF89a'))).toBeNull();
    expect(sniffInput(new Uint8Array())).toBeNull();
  });
});

it('JPEG stays JPEG; PNG and WebP become PNG', () => {
  expect(outputTypeFor('jpeg')).toBe('image/jpeg');
  expect(outputTypeFor('png')).toBe('image/png');
  expect(outputTypeFor('webp')).toBe('image/png');
});

it('names the result after the image', () => {
  expect(croppedFileName('IMG 0042.JPG', 'image/jpeg')).toBe('IMG_0042_crop.jpg');
  expect(croppedFileName('logo.webp', 'image/png')).toBe('logo_crop.png');
  expect(croppedFileName('.png', 'image/png')).toBe('image_crop.png');
});

it('ratios', () => {
  expect(ratioValue('free', { width: 4, height: 3 })).toBeNull();
  expect(ratioValue('original', { width: 4, height: 3 })).toBeCloseTo(4 / 3);
  expect(ratioValue('16:9', { width: 1, height: 1 })).toBeCloseTo(16 / 9);
  expect(ratioValue('3:4', { width: 1, height: 1 })).toBeCloseTo(0.75);
});

describe('cropToBlob', () => {
  const limits = canvasLimits('iPhone', 5);
  it('refuses a crop above the canvas limits before drawing', async () => {
    expect(fitsCanvas(4096, 4096, limits)).toBe(true);
    expect(fitsCanvas(5000, 5000, limits)).toBe(false);
    const err = await cropToBlob({} as ImageBitmap, { x: 0, y: 0, width: 5000, height: 5000 }, 'image/png', limits).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CropError);
    expect((err as CropError).reason).toBe('tooLarge');
  });
});
