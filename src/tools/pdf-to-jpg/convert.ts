import type { PDFDocumentProxy } from 'pdfjs-dist';
import { t } from '../../i18n';
import type { NamedBlob } from '../../core/download';
import { pageFileName, zipFileName } from './filenames';
import type { CanvasLimits } from './presets';
import { renderPageToJpeg } from './render';
import { createZipBuilder, type ZipBuilder } from '../../core/zip';

export interface ConvertProgress {
  /** Pages finished so far. */
  done: number;
  total: number;
  /** Page being rendered now; null when finished. */
  current: number | null;
}

export interface ConvertOptions {
  doc: Pick<PDFDocumentProxy, 'getPage'>;
  /** 1-based page numbers, in output order. */
  pages: readonly number[];
  pageCount: number;
  baseName: string;
  dpi: number;
  quality: number;
  output: 'zip' | 'files';
  canvas: HTMLCanvasElement;
  limits: CanvasLimits;
  signal?: AbortSignal;
  onProgress?: (p: ConvertProgress) => void;
  /** Injected in tests. */
  render?: typeof renderPageToJpeg;
  createZip?: () => ZipBuilder;
}

export type ConvertResult =
  | { kind: 'zip'; file: NamedBlob; downscaledPages: number[]; minEffectiveDpi: number }
  | { kind: 'files'; files: NamedBlob[]; downscaledPages: number[]; minEffectiveDpi: number };

export class PageConvertError extends Error {
  readonly page: number;
  constructor(page: number, cause: unknown) {
    super(t().pdf.pageFailed(page), { cause });
    this.name = 'PageConvertError';
    this.page = page;
  }
}

const isAbort = (e: unknown) => (e as { name?: string } | null)?.name === 'AbortError';
const abortError = () => new DOMException('Conversion cancelled', 'AbortError');

/** Renders the pages one after another (one canvas, one page in memory at a time). */
export async function convert(opts: ConvertOptions): Promise<ConvertResult> {
  if (opts.pages.length === 0) throw new Error('No pages selected');
  const render = opts.render ?? renderPageToJpeg;
  const zip = opts.output === 'zip' ? (opts.createZip ?? createZipBuilder)() : null;
  const files: NamedBlob[] = [];
  const downscaledPages: number[] = [];
  let minEffectiveDpi = Infinity;
  const total = opts.pages.length;

  try {
    for (const [i, pageNumber] of opts.pages.entries()) {
      if (opts.signal?.aborted) throw abortError();
      opts.onProgress?.({ done: i, total, current: pageNumber });
      let rendered;
      try {
        const page = await opts.doc.getPage(pageNumber);
        rendered = await render(page, { dpi: opts.dpi, quality: opts.quality, canvas: opts.canvas, limits: opts.limits, signal: opts.signal });
      } catch (e) {
        throw isAbort(e) ? e : new PageConvertError(pageNumber, e);
      }
      if (rendered.downscaled) downscaledPages.push(pageNumber);
      minEffectiveDpi = Math.min(minEffectiveDpi, rendered.effectiveDpi);
      const name = pageFileName(opts.baseName, pageNumber, opts.pageCount);
      if (zip) await zip.add(name, rendered.blob);
      else files.push({ name, blob: rendered.blob });
    }
    if (opts.signal?.aborted) throw abortError();

    const result: ConvertResult = zip
      ? { kind: 'zip', file: { name: zipFileName(opts.baseName), blob: await zip.finish() }, downscaledPages, minEffectiveDpi }
      : { kind: 'files', files, downscaledPages, minEffectiveDpi };
    opts.onProgress?.({ done: total, total, current: null });
    return result;
  } catch (e) {
    // Drop everything produced so far; the garbage collector frees it.
    files.length = 0;
    throw e;
  }
}
