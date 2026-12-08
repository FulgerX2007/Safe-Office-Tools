import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jpegOrientation, sniffImage } from './image-info';

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'e2e/fixtures', name)));

/** Minimal JPEG: SOI + APP1 Exif with one IFD0 entry (orientation) + EOI. */
function exifJpeg(orientation: number, order: 'II' | 'MM'): Uint8Array {
  const le = order === 'II';
  const u16 = (v: number) => (le ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) => (le ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  const tiff = [...order.split('').map((c) => c.charCodeAt(0)), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = payload.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, ...payload, 0xff, 0xd9]);
}

describe('sniffImage', () => {
  it('recognises JPEG and PNG by content', () => {
    expect(sniffImage(fixture('landscape.jpg'))).toBe('jpeg');
    expect(sniffImage(fixture('alpha.png'))).toBe('png');
  });

  it('rejects anything else, whatever its name', () => {
    expect(sniffImage(fixture('not-an-image.jpg'))).toBeNull();
    expect(sniffImage(fixture('sample-3p.pdf'))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
    expect(sniffImage(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe('jpegOrientation', () => {
  it('reads the tag written by a camera library (Pillow fixture)', () => {
    expect(jpegOrientation(fixture('photo-exif6.jpg'))).toBe(6);
  });

  it('is 1 without EXIF', () => {
    expect(jpegOrientation(fixture('landscape.jpg'))).toBe(1);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('orientation %i, little and big endian', (o) => {
    expect(jpegOrientation(exifJpeg(o, 'II'))).toBe(o);
    expect(jpegOrientation(exifJpeg(o, 'MM'))).toBe(o);
  });

  it('ignores invalid values and broken data instead of throwing', () => {
    expect(jpegOrientation(exifJpeg(9, 'II'))).toBe(1);
    expect(jpegOrientation(exifJpeg(0, 'MM'))).toBe(1);
    const whole = exifJpeg(6, 'II');
    for (let cut = 0; cut < whole.length; cut++) expect([1, 6]).toContain(jpegOrientation(whole.subarray(0, cut)));
    expect(jpegOrientation(fixture('alpha.png'))).toBe(1);
  });
});
