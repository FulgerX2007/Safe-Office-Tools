import { describe, expect, it, vi } from 'vitest';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/worker.mjs' }));
const { decoderOptions, isWebKit, resourceUrls } = await import('./pdfjs');

const UA = {
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  safariIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

describe('isWebKit', () => {
  it.each([
    ['safariMac', true],
    ['safariIos', true],
    ['chromeIos', true], // every iOS browser is WebKit
    ['chrome', false],
    ['edge', false],
    ['firefox', false],
  ] as const)('%s → %s', (name, expected) => expect(isWebKit(UA[name])).toBe(expected));
});

describe('decoderOptions', () => {
  it('turns ImageDecoder off on WebKit, keeps it where it exists elsewhere', () => {
    vi.stubGlobal('ImageDecoder', class {});
    expect(decoderOptions(UA.safariMac)).toEqual({ isImageDecoderSupported: false });
    expect(decoderOptions(UA.chrome)).toEqual({ isImageDecoderSupported: true });
    vi.unstubAllGlobals();
  });

  it('is off where the browser has no ImageDecoder at all', () => {
    expect(decoderOptions(UA.firefox)).toEqual({ isImageDecoderSupported: typeof ImageDecoder !== 'undefined' });
  });
});

describe('resourceUrls', () => {
  it('absolute URLs under /pdfjs/ of the page', () => {
    expect(resourceUrls('https://tools.example/app/index.html')).toMatchObject({ cMapUrl: 'https://tools.example/app/pdfjs/cmaps/', wasmUrl: 'https://tools.example/app/pdfjs/wasm/' });
  });
});
