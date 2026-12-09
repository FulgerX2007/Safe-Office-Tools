import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Download, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { fixture, openHarness } from './harness';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!));

async function openTool(page: Page, files: string[]) {
  await page.goto('./#/merge-pdf');
  await page.locator('input[type="file"]').setInputFiles(files.map(fixturePath));
}

test('merges PDFs in the chosen order; protected, broken and non-PDF files are caught first', async ({ page }) => {
  await openTool(page, ['sample-3p.pdf', 'protected.pdf', 'landscape.jpg', 'cjk.pdf', 'not-a-pdf.pdf']);
  await expect(page.getByRole('alert')).toHaveText('Пропущено — это не PDF: landscape.jpg');
  const rows = page.locator('.file-item');
  await expect(rows.locator('.file-name')).toHaveText(['sample-3p.pdf', 'protected.pdf', 'cjk.pdf', 'not-a-pdf.pdf']);
  await expect(rows.filter({ hasText: 'sample-3p.pdf' })).toContainText('3 страницы');
  await expect(rows.filter({ hasText: 'protected.pdf' })).toContainText('защищён паролем');
  await expect(rows.filter({ hasText: 'not-a-pdf.pdf' })).toContainText('повреждён');
  const merge = page.getByRole('button', { name: 'Объединить', exact: true });
  await expect(merge).toBeDisabled();

  await page.getByRole('button', { name: 'Убрать: protected.pdf' }).click();
  await page.getByRole('button', { name: 'Убрать: not-a-pdf.pdf' }).click();
  await page.getByRole('button', { name: 'Выше: cjk.pdf' }).click();
  await expect(rows.locator('.file-name')).toHaveText(['cjk.pdf', 'sample-3p.pdf']);
  await expect(page.locator('.summary-title')).toHaveText('2 файла → 1 PDF, 4 страницы');

  const [download] = await Promise.all([page.waitForEvent('download'), merge.click()]);
  expect(download.suggestedFilename()).toBe('cjk_merged.pdf');
  await expect(page.locator('.result').getByText(/^Готово: cjk_merged\.pdf/)).toBeVisible();

  const merged = await bytesOf(download);
  const shape = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes, { updateMetadata: false })).getPages().map((p) => ({ ...p.getSize(), rotation: p.getRotation().angle }));
  expect(await shape(merged)).toEqual([...(await shape(new Uint8Array(fixture('cjk.pdf')))), ...(await shape(new Uint8Array(fixture('sample-3p.pdf'))))]);

  // pdf.js parses every merged page (fonts, CJK cMaps) under the production CSP.
  await openHarness(page);
  const opened = await page.evaluate((b) => window.harness.open(b), [...merged]);
  expect(opened).toMatchObject({ pageCount: 4, encrypted: false });
});
