import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!));
/** PNG chunks that could carry the photo's metadata. */
const METADATA_CHUNKS = ['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function openTool(page: Page, files: string[]) {
  await page.goto('./#/jpg-to-png');
  await page.locator('input[type="file"]').setInputFiles(files.map(fixturePath));
}

async function clickAndDownload(page: Page, button: string): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  return download;
}

/** PNG chunk types in file order. */
function chunkTypes(png: Uint8Array): string[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const types: string[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    types.push(String.fromCharCode(...png.subarray(at + 4, at + 8)));
    at += 12 + length;
  }
  return types;
}

/** Decodes the PNG in the page and reads pixels at relative points. */
async function look(page: Page, png: Uint8Array, points: [number, number][]) {
  return page.evaluate(
    async ({ bytes, points }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const rgb = points.map(([x, y]) => [...ctx.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data.slice(0, 3)]);
      return { width: bitmap.width, height: bitmap.height, rgb };
    },
    { bytes: [...png], points },
  );
}

const isRed = ([r, g, b]: number[]) => r! > 170 && g! < 90 && b! < 90;
const isWhite = ([r, g, b]: number[]) => r! > 225 && g! > 225 && b! > 225;
const isGreen = ([r, g, b]: number[]) => r! < 80 && g! > 120 && b! < 80;

test('one phone photo → a PNG turned the right way, without EXIF', async ({ page }) => {
  await openTool(page, ['photo-exif6.jpg']);
  const list = page.getByRole('list', { name: 'Картинки для конвертации' });
  await expect(list.locator('.file-name')).toHaveText(['photo-exif6.jpg']);
  await expect.poll(() => list.locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  const download = await clickAndDownload(page, 'Конвертировать в PNG');
  expect(download.suggestedFilename()).toBe('photo-exif6.png');
  await expect(page.locator('.result').getByText(/^Готово: photo-exif6\.png/)).toBeVisible();

  const png = await bytesOf(download);
  expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  // The canvas writes pixels only: no EXIF, text or time chunks from the photo.
  // Encoders add their own harmless chunks (Firefox and WebKit write a private `deBG`), so check what must be absent.
  const chunks = chunkTypes(png);
  expect(chunks).toContain('IDAT');
  expect(chunks.filter((t) => METADATA_CHUNKS.includes(t))).toEqual([]);

  // Stored 60×40 with the red stripe on top; EXIF 6 → 40×60 with the stripe on the right.
  const { width, height, rgb } = await look(page, png, [
    [0.9, 0.5],
    [0.3, 0.5],
    [0.5, 0.05],
  ]);
  expect({ width, height }).toEqual({ width: 40, height: 60 });
  expect(isRed(rgb[0]!), `right ${rgb[0]}`).toBe(true);
  expect(isWhite(rgb[1]!), `left ${rgb[1]}`).toBe(true);
  expect(isWhite(rgb[2]!), `top ${rgb[2]}`).toBe(true);
});

test('several images → a ZIP of PNGs; non-JPEG files are skipped', async ({ page }) => {
  await openTool(page, ['landscape.jpg', 'photo-exif6.jpg', 'alpha.png', 'not-an-image.jpg']);
  await expect(page.getByRole('alert')).toHaveText('Пропущено — это не JPG: alpha.png, not-an-image.jpg');
  await expect(page.locator('.file-item .file-name')).toHaveText(['landscape.jpg', 'photo-exif6.jpg']);

  const download = await clickAndDownload(page, 'Конвертировать и скачать ZIP');
  expect(download.suggestedFilename()).toBe('landscape_png.zip');
  await expect(page.locator('.result').getByText(/^Готово: landscape_png\.zip/)).toBeVisible();

  const files = unzipSync(await bytesOf(download));
  expect(Object.keys(files)).toEqual(['landscape.png', 'photo-exif6.png']);
  const landscape = await look(page, files['landscape.png']!, [[0.5, 0.5]]);
  expect({ width: landscape.width, height: landscape.height }).toEqual({ width: 80, height: 40 });
  expect(isGreen(landscape.rgb[0]!), `centre ${landscape.rgb[0]}`).toBe(true);
  const photo = await look(page, files['photo-exif6.png']!, []);
  expect({ width: photo.width, height: photo.height }).toEqual({ width: 40, height: 60 });
});

test('remove and clear', async ({ page }) => {
  await openTool(page, ['photo-exif6.jpg', 'landscape.jpg']);
  const names = page.locator('.file-item .file-name');
  await page.getByRole('button', { name: 'Убрать: photo-exif6.jpg' }).click();
  await expect(names).toHaveText(['landscape.jpg']);
  await expect(page.getByRole('button', { name: 'Конвертировать в PNG' })).toBeVisible();
  await page.getByRole('button', { name: 'Очистить' }).click();
  await expect(page.getByText('Перетащите JPG сюда или нажмите, чтобы выбрать')).toBeVisible();
});
