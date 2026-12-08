import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createZipBuilder } from './zip';

const bytes = (...v: number[]) => new Uint8Array(v);

async function unzip(blob: Blob) {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe('createZipBuilder', () => {
  it('stores files with their names and content, in order', async () => {
    const zip = createZipBuilder();
    await zip.add('doc_p01.jpg', new Blob([bytes(0xff, 0xd8, 1)]));
    await zip.add('doc_p02.jpg', new Blob([bytes(0xff, 0xd8, 2)]));
    const blob = await zip.finish();
    expect(blob.type).toBe('application/zip');
    const files = await unzip(blob);
    expect(Object.keys(files)).toEqual(['doc_p01.jpg', 'doc_p02.jpg']);
    expect(files['doc_p02.jpg']).toEqual(bytes(0xff, 0xd8, 2));
  });

  it('keeps call order even when add() is not awaited', async () => {
    const zip = createZipBuilder();
    void zip.add('a.jpg', new Blob([bytes(1)]));
    void zip.add('b.jpg', new Blob([bytes(2)]));
    void zip.add('c.jpg', new Blob([bytes(3)]));
    expect(Object.keys(await unzip(await zip.finish()))).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
  });

  it('stores without compression (JPEG is already compressed)', async () => {
    const zip = createZipBuilder();
    const payload = new Uint8Array(4096).fill(7); // would compress very well
    await zip.add('x.jpg', new Blob([payload]));
    const blob = await zip.finish();
    expect(blob.size).toBeGreaterThan(payload.length);
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const method = u8[8]! | (u8[9]! << 8); // local file header: compression method
    expect(method).toBe(0);
  });

  it('marks Cyrillic file names as UTF-8 (general purpose flag bit 11)', async () => {
    const zip = createZipBuilder();
    await zip.add('Договор_p01.jpg', new Blob([bytes(1)]));
    const blob = await zip.finish();
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const flags = u8[6]! | (u8[7]! << 8);
    expect(flags & 0x800).toBe(0x800);
    expect(Object.keys(await unzip(blob))).toEqual(['Договор_p01.jpg']);
  });

  it('refuses add() after finish()', async () => {
    const zip = createZipBuilder();
    await zip.finish();
    await expect(zip.add('late.jpg', new Blob([bytes(1)]))).rejects.toThrow(/already finished/);
  });
});
