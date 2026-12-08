import type { PDFPageProxy } from 'pdfjs-dist';
import { setJfifDensity } from './jfif';
import { clampScale, type CanvasLimits } from './presets';

export interface RenderOptions {
  dpi: number;
  /** 0…1 */
  quality: number;
  /** Reused between pages. */
  canvas: HTMLCanvasElement;
  limits: CanvasLimits;
  signal?: AbortSignal;
}

export interface RenderedPage {
  blob: Blob;
  width: number;
  height: number;
  effectiveDpi: number;
  downscaled: boolean;
}

const WHITE = '#ffffff';

function abortError(): DOMException {
  return new DOMException('Конвертация отменена', 'AbortError');
}

async function draw(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number, width: number, height: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw abortError();
  canvas.width = width;
  canvas.height = height;
  const viewport = page.getViewport({ scale });
  // JPEG has no alpha: paint on white.
  const task = page.render({ canvas, viewport, background: WHITE });
  const onAbort = () => task.cancel();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await task.promise;
  } catch (e) {
    if (signal?.aborted) throw abortError();
    throw e;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (signal?.aborted) throw abortError();
}

/**
 * Encode the canvas. Chromium encodes large canvases in idle time and may take
 * seconds to call back, so cancelling must not wait for it.
 */
function toBlob(canvas: HTMLCanvasElement, quality: number, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => reject(abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    canvas.toBlob(
      (blob) => {
        signal?.removeEventListener('abort', onAbort);
        if (blob) resolve(blob);
        else reject(new Error('Браузер не смог создать JPEG (возможно, не хватило памяти)'));
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function renderPageToJpeg(page: PDFPageProxy, opts: RenderOptions): Promise<RenderedPage> {
  try {
    const base = page.getViewport({ scale: 1 }); // rotation and UserUnit already applied
    const size = clampScale({ width: base.width, height: base.height }, opts.dpi, opts.limits);
    await draw(page, opts.canvas, size.scale, size.width, size.height, opts.signal);
    const encoded = await toBlob(opts.canvas, opts.quality, opts.signal);
    if (opts.signal?.aborted) throw abortError();
    const bytes = setJfifDensity(new Uint8Array(await encoded.arrayBuffer()), size.effectiveDpi);
    return {
      blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }),
      width: size.width,
      height: size.height,
      effectiveDpi: size.effectiveDpi,
      downscaled: size.downscaled,
    };
  } finally {
    page.cleanup();
  }
}

/** Small preview into its own canvas, `maxWidth` CSS pixels wide (× devicePixelRatio). */
export async function renderThumbnail(page: PDFPageProxy, canvas: HTMLCanvasElement, maxWidth = 160, pixelRatio = 1, signal?: AbortSignal): Promise<void> {
  try {
    const base = page.getViewport({ scale: 1 });
    const scale = (maxWidth * pixelRatio) / base.width;
    await draw(page, canvas, scale, Math.max(1, Math.floor(base.width * scale)), Math.max(1, Math.floor(base.height * scale)), signal);
  } finally {
    page.cleanup();
  }
}

/** Free a canvas' backing store now (Safari keeps it until GC otherwise). */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}
