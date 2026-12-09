import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openHarness } from './harness';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!));
const A4 = { short: 595.28, long: 841.89 };

async function openTool(page: Page, files: string[]) {
  await page.goto('./#/jpg-to-pdf');
  await page.locator('input[type="file"]').setInputFiles(files.map(fixturePath));
}

async function createPdf(page: Page): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Создать PDF' }).click()]);
  return download;
}

const isRed = ([r, g, b]: number[]) => r! > 170 && g! < 90 && b! < 90;
const isWhite = ([r, g, b]: number[]) => r! > 225 && g! > 225 && b! > 225;
const isBlue = ([r, g, b]: number[]) => r! < 80 && g! < 80 && b! > 140;
const isGreen = ([r, g, b]: number[]) => r! < 80 && g! > 120 && b! < 80;

test('photos, PNG and a fake image → one PDF in the chosen order, turned the right way', async ({ page }) => {
  await openTool(page, ['photo-exif6.jpg', 'landscape.jpg', 'alpha.png', 'not-an-image.jpg']);
  await expect(page.getByRole('alert')).toHaveText('Пропущено — это не JPG и не PNG: not-an-image.jpg');
  const list = page.getByRole('list', { name: 'Картинки в порядке страниц' });
  await expect(list.locator('.file-name')).toHaveText(['photo-exif6.jpg', 'landscape.jpg', 'alpha.png']);
  // Previews load from blob: URLs (allowed by img-src) and decode.
  await expect.poll(() => list.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Выше: landscape.jpg' }).click();
  await expect(list.locator('.file-name')).toHaveText(['landscape.jpg', 'photo-exif6.jpg', 'alpha.png']);

  const download = await createPdf(page);
  expect(download.suggestedFilename()).toBe('landscape.pdf');
  await expect(page.locator('.result').getByText(/^Готово: landscape\.pdf/)).toBeVisible();

  const pdf = await bytesOf(download);
  const sizes = (await PDFDocument.load(pdf)).getPages().map((p) => p.getSize());
  expect(sizes).toEqual([
    { width: A4.long, height: A4.short }, // landscape
    { width: A4.short, height: A4.long }, // stored landscape + EXIF 6 → portrait
    { width: A4.short, height: A4.long },
  ]);

  // Render the result with pdf.js and look at the pixels.
  await openHarness(page);
  const look = (pageNumber: number, points: [number, number][]) => page.evaluate((arg) => window.harness.colors(arg.bytes, arg.pageNumber, arg.points), { bytes: [...pdf], pageNumber, points });
  const [green] = (await look(1, [[0.5, 0.5]])).rgb;
  expect(isGreen(green!), `landscape centre ${green}`).toBe(true);
  // The red stripe was along the stored top edge; EXIF 6 turns it to the right edge.
  const photo = (await look(2, [[0.85, 0.5], [0.3, 0.5], [0.5, 0.06]])).rgb;
  expect(isRed(photo[0]!), `right ${photo[0]}`).toBe(true);
  expect(isWhite(photo[1]!), `left ${photo[1]}`).toBe(true);
  expect(isWhite(photo[2]!), `top ${photo[2]}`).toBe(true);
  // PNG: opaque blue left half, transparent right half shows the white page.
  const alpha = (await look(3, [[0.3, 0.5], [0.7, 0.5]])).rgb;
  expect(isBlue(alpha[0]!), `left ${alpha[0]}`).toBe(true);
  expect(isWhite(alpha[1]!), `right ${alpha[1]}`).toBe(true);
});

test('"Same as image" and no margins: the page is the photo at 96 DPI', async ({ page }) => {
  await openTool(page, ['photo-exif6.jpg']);
  await page.getByRole('radio', { name: 'Как у картинки' }).click();
  await page.getByRole('radio', { name: 'Без полей' }).click();
  const pdf = await bytesOf(await createPdf(page));
  expect((await PDFDocument.load(pdf)).getPages().map((p) => p.getSize())).toEqual([{ width: 30, height: 45 }]);
});

test('sort by name, remove, clear', async ({ page }) => {
  await openTool(page, ['photo-exif6.jpg', 'alpha.png', 'landscape.jpg']);
  const names = page.locator('.file-item .file-name');
  await page.getByRole('button', { name: 'Сортировать по имени' }).click();
  await expect(names).toHaveText(['alpha.png', 'landscape.jpg', 'photo-exif6.jpg']);
  await page.getByRole('button', { name: 'Убрать: landscape.jpg' }).click();
  await expect(names).toHaveText(['alpha.png', 'photo-exif6.jpg']);
  await page.getByRole('button', { name: 'Очистить' }).click();
  await expect(page.getByText('Перетащите картинки сюда или нажмите, чтобы выбрать')).toBeVisible();
});
