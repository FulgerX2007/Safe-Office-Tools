import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { base64, fixture, openHarness } from './harness';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!));

async function openTool(page: Page, name: string) {
  await page.goto('./#/compress-pdf');
  await page.locator('input[type="file"]').setInputFiles(fixturePath(name));
}

/** Image XObjects by object number: filter, size and raw bytes. */
async function images(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const out = new Map<string, { filter: string; size: string; contents: Uint8Array }>();
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || o.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    out.set(ref.toString(), { filter: String(o.dict.get(PDFName.of('Filter'))), size: `${o.dict.get(PDFName.of('Width'))}x${o.dict.get(PDFName.of('Height'))}`, contents: o.contents });
  }
  return out;
}

test('recompresses photos and scans in the browser; text, CMYK and masks stay as they were', async ({ page }) => {
  // Encodes three images, then renders two pages twice in pdf.js: slow on CI runners.
  test.slow();
  await openTool(page, 'photos.pdf');
  await expect(page.locator('.file-card')).toContainText('3 страницы');
  await expect(page.locator('.file-card')).toContainText('можно пережать 3 картинки');
  await page.getByRole('radio', { name: /Сильно/ }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Сжать PDF' }).click()]);
  expect(download.suggestedFilename()).toBe('photos_compressed.pdf');
  await expect(page.locator('.result .success')).toHaveText(/^Готово: photos_compressed\.pdf — было .+, стало .+ \(−\d+%\)$/);
  await expect(page.locator('.result')).toContainText('Пережато картинок: 3 из 5.');

  const original = new Uint8Array(fixture('photos.pdf'));
  const compressed = await bytesOf(download);
  expect(compressed.length).toBeLessThan(original.length * 0.4);

  const before = await images(original);
  const after = await images(compressed);
  expect(after.get('6 0 R')).toMatchObject({ filter: '/DCTDecode', size: '836x1170' }); // 1000x1400 scan, capped at 100 DPI on A4
  expect(after.get('9 0 R')).toMatchObject({ filter: '/DCTDecode', size: '600x800' }); // Flate + predictor → JPEG, not upscaled
  expect(after.get('13 0 R')!.contents).toEqual(before.get('13 0 R')!.contents); // CMYK JPEG untouched
  expect(after.get('15 0 R')!.contents).toEqual(before.get('15 0 R')!.contents); // soft mask untouched

  // pdf.js reads the result: text is still text, and the pictures look the same.
  await openHarness(page);
  expect(await page.evaluate((b) => window.harness.open(b), base64(compressed))).toMatchObject({ pageCount: 3 });
  expect(await page.evaluate((b) => window.harness.text(b, 3), base64(compressed))).toContain('Searchable text 12345');
  const points: [number, number][] = [
    [0.25, 0.25],
    [0.5, 0.5],
    [0.75, 0.7],
  ];
  for (const pageNumber of [1, 2]) {
    const look = (bytes: Uint8Array) => page.evaluate((arg) => window.harness.colors(arg.b, arg.n, arg.p), { b: base64(bytes), n: pageNumber, p: points });
    const [a, b] = [(await look(original)).rgb, (await look(compressed)).rgb];
    for (const [i, rgb] of a.entries()) {
      const diff = Math.max(...rgb.map((v, c) => Math.abs(v - b[i]![c]!)));
      expect(diff, `page ${pageNumber} point ${i}: ${rgb} vs ${b[i]}`).toBeLessThan(40);
    }
  }
});

test('a PDF without pictures: warns up front; only the file structure gets packed', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  await expect(page.locator('.file-card')).toContainText('картинок, которые можно пережать, нет');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Сжать PDF' }).click()]);
  // pdf-lib writes compressed object streams, so even a text-only file can shrink a little.
  const out = await bytesOf(download);
  expect(out.length).toBeLessThan(fixture('sample-3p.pdf').length);
  await expect(page.locator('.result')).not.toContainText('Пережато');
  await openHarness(page);
  expect(await page.evaluate((b) => window.harness.text(b, 1), base64(out))).toContain('Page 1 - A4 portrait');
});

test('a protected PDF is refused with the reason', async ({ page }) => {
  await openTool(page, 'protected.pdf');
  await expect(page.getByRole('alert')).toHaveText('PDF защищён паролем или ограничениями — снимите защиту и попробуйте снова. Выберите другой файл.');
});
