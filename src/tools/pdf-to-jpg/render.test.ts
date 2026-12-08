import { describe, expect, it, vi } from 'vitest';
import type { PDFPageProxy } from 'pdfjs-dist';
import { readJfifDensity } from './jfif';
import { canvasLimits } from './presets';
import { releaseCanvas, renderPageToJpeg, renderThumbnail } from './render';

const DESKTOP = canvasLimits('Linux', 0);
const IOS = canvasLimits('iPhone', 5);
const FAKE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);

function fakePage(size = { width: 595.28, height: 841.89 }, renderImpl?: () => Promise<void>) {
  const cancel = vi.fn();
  const render = vi.fn((params: { viewport: { width: number }; background: string }) => {
    void params;
    return { promise: renderImpl ? renderImpl() : Promise.resolve(), cancel };
  });
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({ width: size.width * scale, height: size.height * scale })),
    render,
    cleanup: vi.fn(),
  };
  return { page, cancel, asPage: page as unknown as PDFPageProxy };
}

function fakeCanvas(blob: Blob | null = new Blob([FAKE_JPEG])) {
  return {
    width: 0,
    height: 0,
    toBlob: vi.fn((cb: (b: Blob | null) => void, type: string, quality: number) => {
      void type;
      void quality;
      cb(blob);
    }),
  };
}

const asCanvas = (c: ReturnType<typeof fakeCanvas>) => c as unknown as HTMLCanvasElement;

describe('renderPageToJpeg', () => {
  it.each([
    [72, 595, 841],
    [150, 1240, 1753],
    [300, 2480, 3507],
  ])('A4 at %i DPI → %i×%i', async (dpi, w, h) => {
    const { asPage, page } = fakePage();
    const canvas = fakeCanvas();
    const r = await renderPageToJpeg(asPage, { dpi, quality: 0.85, canvas: asCanvas(canvas), limits: DESKTOP });
    expect([r.width, r.height]).toEqual([w, h]);
    expect([canvas.width, canvas.height]).toEqual([w, h]);
    expect(page.render.mock.calls[0]![0].background).toBe('#ffffff');
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
    expect(page.cleanup).toHaveBeenCalled();
  });

  it('writes the effective DPI into the JPEG header', async () => {
    const { asPage } = fakePage();
    const r = await renderPageToJpeg(asPage, { dpi: 150, quality: 0.9, canvas: asCanvas(fakeCanvas()), limits: DESKTOP });
    expect(r.blob.type).toBe('image/jpeg');
    expect(readJfifDensity(new Uint8Array(await r.blob.arrayBuffer()))).toEqual({ units: 1, x: 150, y: 150 });
  });

  it('reports downscaling and the real DPI', async () => {
    const { asPage } = fakePage();
    const r = await renderPageToJpeg(asPage, { dpi: 600, quality: 0.9, canvas: asCanvas(fakeCanvas()), limits: IOS });
    expect(r.downscaled).toBe(true);
    expect(r.effectiveDpi).toBeLessThan(600);
    expect(readJfifDensity(new Uint8Array(await r.blob.arrayBuffer()))?.x).toBe(r.effectiveDpi);
  });

  it('cancels the render task on abort', async () => {
    const ctrl = new AbortController();
    let rejectRender!: (e: unknown) => void;
    const { asPage, cancel, page } = fakePage(undefined, () => new Promise((_, rej) => (rejectRender = rej)));
    cancel.mockImplementation(() => rejectRender(new Error('Rendering cancelled')));
    const pending = renderPageToJpeg(asPage, { dpi: 72, quality: 0.8, canvas: asCanvas(fakeCanvas()), limits: DESKTOP, signal: ctrl.signal });
    await Promise.resolve();
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancel).toHaveBeenCalled();
    expect(page.cleanup).toHaveBeenCalled();
  });

  it('does not start when already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { asPage, page } = fakePage();
    await expect(renderPageToJpeg(asPage, { dpi: 72, quality: 0.8, canvas: asCanvas(fakeCanvas()), limits: DESKTOP, signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(page.render).not.toHaveBeenCalled();
  });

  it('cancelling while the browser is still encoding does not wait for toBlob', async () => {
    const ctrl = new AbortController();
    const { asPage } = fakePage();
    const canvas = fakeCanvas();
    canvas.toBlob.mockImplementation(() => {}); // never calls back
    const pending = renderPageToJpeg(asPage, { dpi: 72, quality: 0.8, canvas: asCanvas(canvas), limits: DESKTOP, signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 0));
    expect(canvas.toBlob).toHaveBeenCalled();
    ctrl.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('fails clearly when the browser cannot encode (toBlob → null)', async () => {
    const { asPage } = fakePage();
    await expect(renderPageToJpeg(asPage, { dpi: 72, quality: 0.8, canvas: asCanvas(fakeCanvas(null)), limits: DESKTOP })).rejects.toThrow(/could not encode the JPEG/);
  });

  it('propagates render errors', async () => {
    const { asPage, page } = fakePage(undefined, () => Promise.reject(new Error('bad page')));
    await expect(renderPageToJpeg(asPage, { dpi: 72, quality: 0.8, canvas: asCanvas(fakeCanvas()), limits: DESKTOP })).rejects.toThrow('bad page');
    expect(page.cleanup).toHaveBeenCalled();
  });
});

describe('renderThumbnail', () => {
  it('fits the width, honouring the pixel ratio', async () => {
    const { asPage } = fakePage();
    const canvas = fakeCanvas();
    await renderThumbnail(asPage, asCanvas(canvas), 160, 2);
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(452);
  });
});

describe('releaseCanvas', () => {
  it('shrinks the canvas to 0×0', () => {
    const canvas = fakeCanvas();
    canvas.width = 100;
    canvas.height = 100;
    releaseCanvas(asCanvas(canvas));
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });
});
