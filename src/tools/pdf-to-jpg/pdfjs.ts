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

export { pdfjs };
