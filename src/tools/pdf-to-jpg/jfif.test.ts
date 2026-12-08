import { describe, expect, it } from 'vitest';
import { readJfifDensity, setJfifDensity } from './jfif';

// SOI + JFIF APP0 (density 1:1, no units) + a fake rest of the file.
const withApp0 = () =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0xaa, 0xff, 0xd9]);
// SOI followed directly by a quantisation table segment (no APP0).
const withoutApp0 = () => new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x03, 0xaa, 0xff, 0xd9]);

describe('setJfifDensity', () => {
  it('patches an existing APP0 in a copy', () => {
    const src = withApp0();
    const out = setJfifDensity(src, 150);
    expect(readJfifDensity(out)).toEqual({ units: 1, x: 150, y: 150 });
    expect(out).toHaveLength(src.length);
    expect(readJfifDensity(src)).toEqual({ units: 0, x: 1, y: 1 });
    expect(out.subarray(20)).toEqual(src.subarray(20));
  });

  it('inserts an APP0 right after SOI when missing', () => {
    const src = withoutApp0();
    const out = setJfifDensity(src, 300);
    expect(out).toHaveLength(src.length + 18);
    expect(readJfifDensity(out)).toEqual({ units: 1, x: 300, y: 300 });
    expect([...out.subarray(20)]).toEqual([...src.subarray(2)]);
  });

  it('handles values above 255 and clamps out-of-range DPI', () => {
    expect(readJfifDensity(setJfifDensity(withApp0(), 600))?.x).toBe(600);
    expect(readJfifDensity(setJfifDensity(withApp0(), 1e9))?.x).toBe(65535);
    expect(readJfifDensity(setJfifDensity(withApp0(), 0))?.x).toBe(1);
  });

  it('rejects non-JPEG input', () => {
    expect(() => setJfifDensity(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 72)).toThrow(/Not a JPEG/);
    expect(() => setJfifDensity(new Uint8Array([0xff]), 72)).toThrow(/Not a JPEG/);
  });
});

describe('readJfifDensity', () => {
  it('returns null without a JFIF header', () => expect(readJfifDensity(withoutApp0())).toBeNull());
});
