import { base64, fixture, openHarness } from './harness';
import { expect, test } from './fixtures/network-guard';

test.describe('rendering pages to JPEG', () => {
  test('A4 portrait at 150 DPI', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate((b) => window.harness.render(b, 1, 150, 0.85), fixture('sample-3p.pdf'));
    expect(r.head).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect([r.width, r.height]).toEqual([1240, 1753]);
    expect(r.decoded).toEqual({ width: 1240, height: 1753 });
    expect(r.density).toEqual({ units: 1, x: 150, y: 150 });
    expect(r.downscaled).toBe(false);
    expect(r.cornerBrightness).toBeGreaterThan(245); // white background, not black
  });

  test('landscape page stays landscape', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate((b) => window.harness.render(b, 2, 72, 0.8), fixture('sample-3p.pdf'));
    expect(r.decoded.width).toBeGreaterThan(r.decoded.height);
    expect([r.width, r.height]).toEqual([841, 595]);
  });

  test('/Rotate 90 is applied', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate((b) => window.harness.render(b, 3, 72, 0.8), fixture('sample-3p.pdf'));
    expect(r.decoded.width).toBeGreaterThan(r.decoded.height);
  });

  test('higher quality → bigger file', async ({ page }) => {
    await openHarness(page);
    const bytes = fixture('sample-3p.pdf');
    const low = await page.evaluate((b) => window.harness.render(b, 1, 150, 0.5), bytes);
    const high = await page.evaluate((b) => window.harness.render(b, 1, 150, 0.95), bytes);
    expect(high.bytes).toBeGreaterThan(low.bytes);
  });

  test('JPEG images inside a PDF are drawn (not blank)', async ({ page }) => {
    // Regression: WebKit's ImageDecoder gave pdf.js white pixels for every scan.
    await openHarness(page);
    const { rgb } = await page.evaluate((b) => window.harness.colors(b, 1, [[0.5, 0.5], [0.25, 0.25]]), base64(fixture('photos.pdf')));
    for (const px of rgb) expect(Math.min(...px), `${px}`).toBeLessThan(200);
  });

  for (const name of ['jpx.pdf', 'cjk.pdf'] as const) {
    test(`renders ${name} without CSP violations`, async ({ page }) => {
      await openHarness(page);
      const r = await page.evaluate((b) => window.harness.render(b, 1, 72, 0.8), fixture(name));
      expect(r.head).toEqual([0xff, 0xd8, 0xff, 0xe0]);
      expect(r.decoded.width).toBeGreaterThan(0);
    });
  }
});
