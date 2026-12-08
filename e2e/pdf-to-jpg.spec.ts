import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import type { Download, Page } from '@playwright/test';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

async function openTool(page: Page, fixture: string) {
  await page.goto('./#/pdf-to-jpg');
  await page.locator('input[type="file"]').setInputFiles(fixturePath(fixture));
}

async function bytesOf(download: Download): Promise<Uint8Array> {
  return new Uint8Array(readFileSync((await download.path())!));
}

test('converts every page into a ZIP of real JPEGs', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  await expect(page.getByText('Выбрано 3 из 3')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click()]);
  expect(download.suggestedFilename()).toBe('sample-3p_jpg.zip');
  const files = unzipSync(await bytesOf(download));
  expect(Object.keys(files)).toEqual(['sample-3p_p01.jpg', 'sample-3p_p02.jpg', 'sample-3p_p03.jpg']);
  for (const jpg of Object.values(files)) expect([...jpg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  await expect(page.locator('.result').getByText(/Готово: sample-3p_jpg\.zip/)).toBeVisible();
});

test('one page, one by one', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  await page.getByLabel('Какие страницы конвертировать').fill('2');
  await expect(page.getByText('Выбрано 1 из 3')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Скачать по одной' }).click()]);
  expect(download.suggestedFilename()).toBe('sample-3p_p02.jpg');
  expect([...(await bytesOf(download)).subarray(0, 2)]).toEqual([0xff, 0xd8]);
  await expect(page.locator('.result').getByText('Готово: скачано 1 файл')).toBeVisible();
});

test('thumbnails are drawn and clicking one toggles the page', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  const canvas = page.locator('canvas.thumb-canvas').first();
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0);
  await page.getByRole('checkbox', { name: 'Стр. 2' }).uncheck();
  await expect(page.getByLabel('Какие страницы конвертировать')).toHaveValue('1, 3');
});

test('password: wrong, then right', async ({ page }) => {
  await openTool(page, 'protected.pdf');
  await page.getByLabel('Пароль').fill('nope');
  await page.getByRole('button', { name: 'Открыть' }).click();
  await expect(page.getByRole('alert')).toHaveText(/Неверный пароль/);
  await expect(page.getByLabel('Пароль')).toHaveValue('');
  await page.getByLabel('Пароль').fill('test123');
  await page.getByRole('button', { name: 'Открыть' }).click();
  await expect(page.getByText(/защищён паролем/)).toBeVisible();
  await expect(page.getByText('Выбрано 3 из 3')).toBeVisible();
});

test('not a PDF → readable error', async ({ page }) => {
  await openTool(page, 'not-a-pdf.pdf');
  await expect(page.getByRole('alert')).toHaveText('Файл повреждён или это не PDF. Выберите другой файл.');
});

test('cancel stops the conversion without a download', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  await page.getByText('Тонкая настройка DPI и качества').click();
  await page.getByLabel(/Разрешение, DPI/).fill('600');
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click();
  await page.getByRole('button', { name: 'Отменить' }).click();
  await expect(page.locator('.result').getByText('Конвертация отменена')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отменить' })).toBeHidden();
  expect(downloaded).toBe(false);
});

test('"Стереть сейчас" returns to an empty tool', async ({ page }) => {
  await openTool(page, 'sample-3p.pdf');
  await expect(page.getByText('Выбрано 3 из 3')).toBeVisible();
  await page.getByRole('button', { name: 'Стереть сейчас' }).click();
  await expect(page.getByText('Перетащите PDF сюда или нажмите, чтобы выбрать')).toBeVisible();
  await expect(page.getByText('sample-3p.pdf')).toHaveCount(0);
});

test('empty file → readable error', async ({ page }) => {
  await openTool(page, 'empty.pdf');
  await expect(page.getByRole('alert')).toContainText('Файл пустой');
});

test('250 pages: memory warning at maximum quality, and a long run can be cancelled', async ({ page }) => {
  await openTool(page, 'many-250p.pdf');
  await expect(page.getByText('Выбрано 250 из 250')).toBeVisible();
  const warning = page.locator('.warnings').getByText(/займёт около .* памяти/);
  await expect(warning).toBeHidden();
  await page.locator('[data-preset="max"]').click();
  await expect(warning).toBeVisible();

  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click();
  await expect(page.locator('progress')).toBeVisible();
  await page.getByRole('button', { name: 'Отменить' }).click();
  await expect(page.locator('.result').getByText('Конвертация отменена')).toBeVisible();
  expect(downloaded).toBe(false);
});
