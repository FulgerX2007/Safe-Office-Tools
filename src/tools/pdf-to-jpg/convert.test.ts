import { describe, expect, it, vi } from 'vitest';
import { convert, PageConvertError, type ConvertOptions } from './convert';
import { canvasLimits } from './presets';
import type { RenderedPage } from './render';
import type { ZipBuilder } from '../../core/zip';

const rendered = (page: number, extra: Partial<RenderedPage> = {}): RenderedPage => ({
  blob: new Blob([`jpeg-${page}`]),
  width: 10,
  height: 10,
  effectiveDpi: 150,
  downscaled: false,
  ...extra,
});

function setup(overrides: Partial<ConvertOptions> = {}) {
  const getPage = vi.fn(async (n: number) => ({ n }));
  const render = vi.fn(async (page: unknown, _opts?: unknown) => rendered((page as { n: number }).n));
  const added: string[] = [];
  const zip: ZipBuilder = {
    add: vi.fn(async (name: string) => void added.push(name)),
    finish: vi.fn(async () => new Blob(['zip'], { type: 'application/zip' })),
  };
  const opts: ConvertOptions = {
    doc: { getPage } as unknown as ConvertOptions['doc'],
    pages: [1, 3, 5],
    pageCount: 12,
    baseName: 'Договор',
    dpi: 150,
    quality: 0.85,
    output: 'zip',
    canvas: {} as HTMLCanvasElement,
    limits: canvasLimits('Linux', 0),
    render: render as unknown as ConvertOptions['render'],
    createZip: () => zip,
    ...overrides,
  };
  return { opts, getPage, render, zip, added };
}

describe('convert', () => {
  it('renders the selected pages in order into a ZIP', async () => {
    const s = setup();
    const r = await convert(s.opts);
    expect(s.getPage.mock.calls.map((c) => c[0])).toEqual([1, 3, 5]);
    expect(s.added).toEqual(['Договор_p01.jpg', 'Договор_p03.jpg', 'Договор_p05.jpg']);
    expect(r.kind).toBe('zip');
    if (r.kind === 'zip') expect(r.file.name).toBe('Договор_jpg.zip');
  });

  it('passes DPI, quality, canvas and signal to the renderer', async () => {
    const ctrl = new AbortController();
    const s = setup({ signal: ctrl.signal });
    await convert(s.opts);
    expect(s.render.mock.calls[0]![1]).toMatchObject({ dpi: 150, quality: 0.85, canvas: s.opts.canvas, signal: ctrl.signal });
  });

  it('returns separate files in "files" mode', async () => {
    const s = setup({ output: 'files', pages: [2] });
    const r = await convert(s.opts);
    expect(r.kind).toBe('files');
    if (r.kind === 'files') expect(r.files.map((f) => f.name)).toEqual(['Договор_p02.jpg']);
    expect(s.zip.add).not.toHaveBeenCalled();
  });

  it('reports progress: page N of M, then done', async () => {
    const s = setup();
    const events: unknown[] = [];
    await convert({ ...s.opts, onProgress: (p) => events.push(p) });
    expect(events).toEqual([
      { done: 0, total: 3, current: 1 },
      { done: 1, total: 3, current: 3 },
      { done: 2, total: 3, current: 5 },
      { done: 3, total: 3, current: null },
    ]);
  });

  it('collects downscaled pages and the lowest DPI reached', async () => {
    const s = setup();
    s.render.mockImplementation(async (page: unknown) => {
      const n = (page as { n: number }).n;
      return rendered(n, n === 3 ? { downscaled: true, effectiveDpi: 420 } : {});
    });
    const r = await convert(s.opts);
    expect(r.downscaledPages).toEqual([3]);
    expect(r.minEffectiveDpi).toBe(150);
  });

  it('stops on abort between pages and does not finish the ZIP', async () => {
    const ctrl = new AbortController();
    const s = setup({ signal: ctrl.signal });
    s.render.mockImplementation(async (page: unknown) => {
      const n = (page as { n: number }).n;
      if (n === 3) ctrl.abort();
      return rendered(n);
    });
    await expect(convert(s.opts)).rejects.toMatchObject({ name: 'AbortError' });
    expect(s.getPage).toHaveBeenCalledTimes(2);
    expect(s.zip.finish).not.toHaveBeenCalled();
  });

  it('passes an AbortError from the renderer through unchanged', async () => {
    const s = setup();
    s.render.mockRejectedValue(new DOMException('x', 'AbortError'));
    await expect(convert(s.opts)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('wraps a page failure with the page number', async () => {
    const s = setup();
    s.render.mockImplementation(async (page: unknown) => {
      const n = (page as { n: number }).n;
      if (n === 5) throw new Error('corrupt stream');
      return rendered(n);
    });
    const err = await convert(s.opts).catch((e) => e);
    expect(err).toBeInstanceOf(PageConvertError);
    expect(err.page).toBe(5);
    expect(err.message).toBe('Не удалось обработать страницу 5');
    expect(err.cause.message).toBe('corrupt stream');
    expect(s.zip.finish).not.toHaveBeenCalled();
  });

  it('refuses an empty selection', async () => {
    await expect(convert(setup({ pages: [] }).opts)).rejects.toThrow(/No pages/);
  });
});
