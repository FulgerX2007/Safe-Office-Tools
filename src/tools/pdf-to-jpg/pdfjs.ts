// The one place that configures pdf.js. Everything is loaded from our own origin.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Absolute URLs: the worker resolves relative ones against its own location. */
export function resourceUrls(base: string = document.baseURI) {
  const root = new URL('pdfjs/', base).href;
  return {
    cMapUrl: `${root}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${root}standard_fonts/`,
    wasmUrl: `${root}wasm/`,
    iccUrl: `${root}iccs/`,
  };
}

/**
 * WebKit (Safari, and every browser on iOS) exposes WebCodecs ImageDecoder,
 * but pdf.js gets blank pixels from it for JPEG images: scans render white.
 * There we turn it off and pdf.js uses its own JPEG decoder (slower, correct).
 */
export function isWebKit(userAgent: string): boolean {
  return /AppleWebKit/.test(userAgent) && !/Chrome|Chromium|Edg\//.test(userAgent);
}

export function decoderOptions(userAgent: string = navigator.userAgent) {
  return { isImageDecoderSupported: !isWebKit(userAgent) && typeof ImageDecoder !== 'undefined' };
}

export { pdfjs };
