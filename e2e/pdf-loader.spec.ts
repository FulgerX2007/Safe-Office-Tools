import { fixture, openHarness } from './harness';
import { expect, test } from './fixtures/network-guard';

test.describe('pdf.js loading under the production CSP', () => {
  test('opens a plain PDF and loads standard fonts from our origin', async ({ page }) => {
    const urls: string[] = [];
    page.context().on('request', (r) => urls.push(r.url()));
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('sample-3p.pdf'));
    expect(result).toEqual({ pageCount: 3, encrypted: false, asked: [] });
    expect(urls.some((u) => u.includes('/pdfjs/standard_fonts/'))).toBe(true);
    expect(urls.some((u) => /pdf\.worker.*\.mjs$/.test(u))).toBe(true);
  });

  test('password: wrong, then right', async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes, ['nope', 'test123']), fixture('protected.pdf'));
    expect(result).toEqual({ pageCount: 3, encrypted: true, asked: ['need', 'incorrect'] });
  });

  test('password: cancelled', async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes, []), fixture('protected.pdf'));
    expect(result).toMatchObject({ error: 'PdfCancelledError', asked: ['need'] });
  });

  test('JPEG 2000 image decodes via the WASM decoder (wasm-unsafe-eval)', async ({ page }) => {
    const urls: string[] = [];
    page.context().on('request', (r) => urls.push(r.url()));
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('jpx.pdf'));
    expect(result).toEqual({ pageCount: 1, encrypted: false, asked: [] });
    expect(urls.some((u) => u.endsWith('/pdfjs/wasm/openjpeg.wasm'))).toBe(true);
    // Without 'wasm-unsafe-eval' pdf.js silently falls back to a slow JS decoder.
    expect(urls.filter((u) => u.includes('nowasm_fallback'))).toEqual([]);
  });

  test('CJK text loads its packed cMap from our origin', async ({ page }) => {
    const urls: string[] = [];
    page.context().on('request', (r) => urls.push(r.url()));
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('cjk.pdf'));
    expect(result).toEqual({ pageCount: 1, encrypted: false, asked: [] });
    expect(urls.some((u) => u.endsWith('/pdfjs/cmaps/UniJIS-UCS2-H.bcmap'))).toBe(true);
  });

  for (const [name, message] of [
    ['not-a-pdf.pdf', 'Файл повреждён или это не PDF'],
    ['empty.pdf', 'Файл пустой'],
  ] as const) {
    test(`rejects ${name} with a readable error`, async ({ page }) => {
      await openHarness(page);
      const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture(name));
      expect(result).toMatchObject({ error: 'PdfInvalidError', message });
    });
  }

  test('truncated PDF: pdf.js recovers what it can', async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('truncated.pdf'));
    // Either outcome is acceptable as long as it is not a crash; record which one we get.
    if (result.error) expect(result.error).toBe('PdfInvalidError');
    else expect(result.pageCount).toBeGreaterThanOrEqual(1);
  });
});
