// Test-only entry. Built only with `vite build --mode e2e`; never in production.
import { readJfifDensity } from '../../src/tools/pdf-to-jpg/jfif';
import { openPdf } from '../../src/tools/pdf-to-jpg/pdf-loader';
import { canvasLimits } from '../../src/tools/pdf-to-jpg/presets';
import { renderPageToJpeg } from '../../src/tools/pdf-to-jpg/render';

interface ProbeResult {
  rejected: boolean;
  violatedDirective: string | null;
}

/**
 * PDF bytes as a number array (small fixtures) or base64 (large files: much
 * cheaper to pass through page.evaluate).
 */
type PdfBytes = number[] | string;

function toBytes(data: PdfBytes): Uint8Array<ArrayBuffer> {
  if (typeof data !== 'string') return new Uint8Array(data);
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * This page lives at /e2e/harness/, but pdf.js resources are served from the
 * app root (/pdfjs/…), as they are for the real app at /index.html.
 */
const APP_ROOT = new URL('../../', location.href).href;

function probeWorkerFetch(url: string): Promise<ProbeResult> {
  const worker = new Worker(new URL('./probe-worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<ProbeResult>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(url);
  });
}

interface OpenResult {
  pageCount?: number;
  encrypted?: boolean;
  error?: string;
  message?: string;
  asked: string[];
}

/** Open a PDF and parse every page (fonts, cMaps, images) without drawing. */
async function open(bytes: PdfBytes, passwords: string[] = []): Promise<OpenResult> {
  const queue = [...passwords];
  const asked: string[] = [];
  try {
    const pdf = await openPdf(new Blob([toBytes(bytes)]), {
      resourceBase: APP_ROOT,
      askPassword: async (reason) => {
        asked.push(reason);
        return queue.shift() ?? null;
      },
    });
    for (let n = 1; n <= pdf.pageCount; n++) {
      const page = await pdf.doc.getPage(n);
      await page.getOperatorList();
      page.cleanup();
    }
    const result = { pageCount: pdf.pageCount, encrypted: pdf.encrypted, asked };
    await pdf.destroy();
    return result;
  } catch (e) {
    const err = e as Error;
    return { error: err.name, message: err.message, asked };
  }
}

interface RenderResult {
  width: number;
  height: number;
  effectiveDpi: number;
  downscaled: boolean;
  bytes: number;
  head: number[];
  density: ReturnType<typeof readJfifDensity>;
  decoded: { width: number; height: number };
  /** Mean brightness of the top-left corner (white background → ~255). */
  cornerBrightness: number;
}

async function render(bytes: PdfBytes, pageNumber: number, dpi: number, quality: number): Promise<RenderResult> {
  const pdf = await openPdf(new Blob([toBytes(bytes)]), { askPassword: async () => null, resourceBase: APP_ROOT });
  try {
    const page = await pdf.doc.getPage(pageNumber);
    const canvas = document.createElement('canvas');
    const r = await renderPageToJpeg(page, { dpi, quality, canvas, limits: canvasLimits(navigator.userAgent, navigator.maxTouchPoints) });
    const jpeg = new Uint8Array(await r.blob.arrayBuffer());
    const bitmap = await createImageBitmap(r.blob);
    const probe = new OffscreenCanvas(8, 8).getContext('2d')!;
    probe.drawImage(bitmap, 0, 0, 8, 8, 0, 0, 8, 8);
    const px = probe.getImageData(0, 0, 8, 8).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
    const result = {
      width: r.width,
      height: r.height,
      effectiveDpi: r.effectiveDpi,
      downscaled: r.downscaled,
      bytes: jpeg.length,
      head: [...jpeg.subarray(0, 4)],
      density: readJfifDensity(jpeg),
      decoded: { width: bitmap.width, height: bitmap.height },
      cornerBrightness: Math.round(sum / 64),
    };
    bitmap.close();
    return result;
  } finally {
    await pdf.destroy();
  }
}

/**
 * Render a page at 72 DPI and read the colour at points given as fractions of
 * the page (0,0 = top-left). Used to check orientation and transparency.
 */
async function colors(bytes: PdfBytes, pageNumber: number, points: [number, number][]): Promise<{ width: number; height: number; rgb: number[][] }> {
  const pdf = await openPdf(new Blob([toBytes(bytes)]), { askPassword: async () => null, resourceBase: APP_ROOT });
  try {
    const page = await pdf.doc.getPage(pageNumber);
    const canvas = document.createElement('canvas');
    const r = await renderPageToJpeg(page, { dpi: 72, quality: 1, canvas, limits: canvasLimits(navigator.userAgent, navigator.maxTouchPoints) });
    const bitmap = await createImageBitmap(r.blob);
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const rgb = points.map(([fx, fy]) => {
      const d = ctx.getImageData(Math.floor(fx * (bitmap.width - 1)), Math.floor(fy * (bitmap.height - 1)), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    });
    const result = { width: bitmap.width, height: bitmap.height, rgb };
    bitmap.close();
    return result;
  } finally {
    await pdf.destroy();
  }
}

/** Text of a page as pdf.js extracts it (proves text is still text). */
async function text(bytes: PdfBytes, pageNumber: number): Promise<string> {
  const pdf = await openPdf(new Blob([toBytes(bytes)]), { askPassword: async () => null, resourceBase: APP_ROOT });
  try {
    const page = await pdf.doc.getPage(pageNumber);
    const content = await page.getTextContent();
    return content.items.map((item) => ('str' in item ? item.str : '')).join('');
  } finally {
    await pdf.destroy();
  }
}

const harness = { probeWorkerFetch, open, render, colors, text };
declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
document.getElementById('status')!.textContent = 'ready';
