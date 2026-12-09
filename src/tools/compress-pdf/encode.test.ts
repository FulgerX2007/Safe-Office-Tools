import { describe, expect, it } from 'vitest';
import { stripApp1 } from './encode';

const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];

describe('stripApp1', () => {
  it('removes EXIF/XMP segments and keeps everything else', () => {
    const app0 = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]);
    const app1 = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3]);
    const dqt = seg(0xdb, [0, 1, 2]);
    const scan = [0xff, 0xda, 0, 2, 9, 9, 9, 0xff, 0xd9];
    const jpeg = new Uint8Array([0xff, 0xd8, ...app0, ...app1, ...dqt, ...scan]);
    expect([...stripApp1(jpeg)]).toEqual([0xff, 0xd8, ...app0, ...dqt, ...scan]);
  });

  it('returns the same bytes when there is nothing to strip, or it is not a JPEG', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, ...seg(0xe0, [1]), 0xff, 0xd9]);
    expect(stripApp1(jpeg)).toBe(jpeg);
    const png = new Uint8Array([0x89, 0x50]);
    expect(stripApp1(png)).toBe(png);
  });
});
