import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!));

async function openTool(page: Page, file: string) {
  await page.goto('./#/crop-image');
  await page.locator('input[type="file"]').setInputFiles(fixturePath(file));
  await expect(page.locator('canvas.crop-canvas')).toBeVisible();
}

async function setFrame(page: Page, frame: { x: number; y: number; width: number; height: number }) {
  // Size first, so the position fits.
  for (const [label, value] of [
    ['Ширина', frame.width],
    ['Высота', frame.height],
    ['Слева', frame.x],
    ['Сверху', frame.y],
  ] as const) {
    await page.getByLabel(label, { exact: true }).fill(String(value));
    await page.getByLabel(label, { exact: true }).press('Enter');
  }
}

const frame = async (page: Page) => {
  const read = (label: string) => page.getByLabel(label, { exact: true }).inputValue().then(Number);
  return { x: await read('Слева'), y: await read('Сверху'), width: await read('Ширина'), height: await read('Высота') };
};

async function cropAndDownload(page: Page): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Обрезать и скачать' }).click()]);
  return download;
}

/** Decodes the image in the page and reads RGBA at relative points. */
async function look(page: Page, bytes: Uint8Array, type: string, points: [number, number][]) {
  return page.evaluate(
    async ({ bytes, type, points }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const rgba = points.map(([x, y]) => [...ctx.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data]);
      return { width: bitmap.width, height: bitmap.height, rgba };
    },
    { bytes: [...bytes], type, points },
  );
}

const isRed = ([r, g, b]: number[]) => r! > 170 && g! < 90 && b! < 90;
const isWhite = ([r, g, b]: number[]) => r! > 225 && g! > 225 && b! > 225;
const isBlue = ([r, g, b, a]: number[]) => r! < 40 && g! < 40 && b! > 160 && a === 255;

test('a phone photo is cropped the way it is shown, to a JPEG without EXIF', async ({ page }) => {
  await openTool(page, 'photo-exif6.jpg');
  // Stored 60×40 with EXIF 6: shown 40×60 with the red stripe (10 px) on the right.
  await expect(page.locator('.file-card')).toContainText('40 × 60 px');
  await setFrame(page, { x: 25, y: 0, width: 15, height: 60 });
  await expect(page.locator('.summary-title')).toHaveText('Результат: 15 × 60 px, JPG');

  const download = await cropAndDownload(page);
  expect(download.suggestedFilename()).toBe('photo-exif6_crop.jpg');
  await expect(page.locator('.result').getByText(/^Готово: photo-exif6_crop\.jpg/)).toBeVisible();

  const jpeg = await bytesOf(download);
  expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(Buffer.from(jpeg).includes(Buffer.from('Exif\0\0', 'latin1')), 'no EXIF segment').toBe(false);
  const { width, height, rgba } = await look(page, jpeg, 'image/jpeg', [
    [0.9, 0.5],
    [0.1, 0.5],
  ]);
  expect({ width, height }).toEqual({ width: 15, height: 60 });
  expect(isRed(rgba[0]!), `right ${rgba[0]}`).toBe(true);
  expect(isWhite(rgba[1]!), `left ${rgba[1]}`).toBe(true);
});

test('a PNG keeps its transparency', async ({ page }) => {
  await openTool(page, 'alpha.png');
  await setFrame(page, { x: 10, y: 5, width: 20, height: 30 });
  const download = await cropAndDownload(page);
  expect(download.suggestedFilename()).toBe('alpha_crop.png');
  const { width, height, rgba } = await look(page, await bytesOf(download), 'image/png', [
    [0.2, 0.5],
    [0.8, 0.5],
  ]);
  expect({ width, height }).toEqual({ width: 20, height: 30 });
  expect(isBlue(rgba[0]!), `left ${rgba[0]}`).toBe(true);
  expect(rgba[1]![3], `right alpha ${rgba[1]}`).toBe(0);
});

test('the frame follows the mouse and the keyboard; ratios lock it', async ({ page }) => {
  await openTool(page, 'landscape.jpg'); // 80×40
  await page.getByRole('radio', { name: '1:1' }).click();
  expect(await frame(page)).toEqual({ x: 20, y: 0, width: 40, height: 40 });

  const canvas = page.locator('canvas.crop-canvas');
  const box = (await canvas.boundingBox())!;
  const at = (x: number, y: number) => [box.x + (x * box.width) / 80, box.y + (y * box.height) / 40] as const;

  // Drag the inside of the frame far to the left: it stops at the edge.
  await page.mouse.move(...at(40, 20));
  await page.mouse.down();
  await page.mouse.move(...at(-20, 20), { steps: 5 });
  await page.mouse.up();
  expect(await frame(page)).toEqual({ x: 0, y: 0, width: 40, height: 40 });

  // Drag the bottom-right corner inwards: the square shrinks, the top-left corner stays.
  await page.mouse.move(...at(39.5, 39.5)); // just inside the canvas
  await page.mouse.down();
  await page.mouse.move(...at(20, 20), { steps: 5 });
  await page.mouse.up();
  const shrunk = await frame(page);
  expect(shrunk.x).toBe(0);
  expect(shrunk.y).toBe(0);
  expect(shrunk.width).toBe(shrunk.height);
  expect(Math.abs(shrunk.width - 20)).toBeLessThanOrEqual(2);

  await canvas.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowDown');
  expect(await frame(page)).toEqual({ x: 10, y: 1, width: shrunk.width, height: shrunk.height });

  await page.getByRole('button', { name: 'Сбросить рамку' }).click();
  expect(await frame(page)).toEqual({ x: 20, y: 0, width: 40, height: 40 });
});

test('a file that is not an image is refused; another one can be chosen', async ({ page }) => {
  await page.goto('./#/crop-image');
  await page.locator('input[type="file"]').setInputFiles(fixturePath('not-an-image.jpg'));
  await expect(page.getByRole('alert')).toHaveText('«not-an-image.jpg» — это не JPG, PNG или WebP. Выберите другой файл.');
  await page.locator('input[type="file"]').setInputFiles(fixturePath('landscape.jpg'));
  await expect(page.locator('.file-name')).toHaveText('landscape.jpg');
  await page.getByRole('button', { name: 'Выбрать другую' }).click();
  await expect(page.getByText('Перетащите картинку сюда или нажмите, чтобы выбрать')).toBeVisible();
});
