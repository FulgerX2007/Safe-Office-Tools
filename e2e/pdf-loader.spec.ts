import { fixture, openHarness, trackPdfjsResources, type ResourceHit } from './harness';
import { expect, test } from './fixtures/network-guard';

/** Every pdf.js resource came from /pdfjs/ at the app root, as the real file (never index.html). */
function expectRealFiles(hits: ResourceHit[]) {
  expect(hits.length).toBeGreaterThan(0);
  for (const hit of hits) {
    expect(hit.path, JSON.stringify(hit)).toMatch(/^\/pdfjs\//);
    expect(hit.status, JSON.stringify(hit)).toBe(200);
    expect(hit.type, JSON.stringify(hit)).not.toMatch(/html/);
  }
}

test.describe('pdf.js loading under the production CSP', () => {
  test('opens a plain PDF and loads standard fonts from our origin', async ({ page }) => {
    const urls: string[] = [];
    page.context().on('request', (r) => urls.push(r.url()));
    const hits = trackPdfjsResources(page.context());
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('sample-3p.pdf'));
    expect(result).toEqual({ pageCount: 3, encrypted: false, asked: [] });
    expect(urls.some((u) => /pdf\.worker.*\.mjs$/.test(u))).toBe(true);
    // Worker requests can be reported a moment after the page call returns (Firefox).
    await expect.poll(() => hits.some((h) => h.path.startsWith('/pdfjs/standard_fonts/'))).toBe(true);
    expectRealFiles(hits);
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
    const hits = trackPdfjsResources(page.context());
    await openHarness(page);
    // Images are decoded when drawn (open() alone would close the document first).
    // The 64×64 gradient covers the middle of the page; the corner is the white page.
    const { rgb } = await page.evaluate((b) => window.harness.colors(b, 1, [[0.5, 0.41], [0.03, 0.03]]), fixture('jpx.pdf'));
    expect(Math.min(...rgb[0]!), `image ${rgb[0]}`).toBeLessThan(200);
    expect(Math.min(...rgb[1]!), `corner ${rgb[1]}`).toBeGreaterThan(240);
    await expect.poll(() => hits.find((h) => h.path === '/pdfjs/wasm/openjpeg.wasm')?.type).toBe('application/wasm');
    expectRealFiles(hits);
    // Without 'wasm-unsafe-eval' pdf.js silently falls back to a slow JS decoder.
    expect(urls.filter((u) => u.includes('nowasm_fallback'))).toEqual([]);
  });

  test('CJK text loads its packed cMap from our origin', async ({ page }) => {
    const hits = trackPdfjsResources(page.context());
    await openHarness(page);
    const result = await page.evaluate((bytes) => window.harness.open(bytes), fixture('cjk.pdf'));
    expect(result).toEqual({ pageCount: 1, encrypted: false, asked: [] });
    await expect.poll(() => hits.some((h) => h.path === '/pdfjs/cmaps/UniJIS-UCS2-H.bcmap')).toBe(true);
    expectRealFiles(hits);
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
