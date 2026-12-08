import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const trust = (page: import('@playwright/test').Page, key: string) => page.locator(`[data-trust="${key}"]`);

test('after a conversion the page has made 0 requests to other hosts', async ({ page }) => {
  await page.goto('./#/pdf-to-jpg');
  await page.locator('input[type="file"]').setInputFiles(fixturePath('cjk.pdf'));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('cjk_jpg.zip');
  await expect(page.locator('.result').getByText(/Готово/)).toBeVisible();
  await expect(trust(page, 'requests')).toHaveText('0');
  // Cross-check with the browser's own resource timing.
  const foreign = await page.evaluate(() =>
    performance.getEntriesByType('resource').filter((e) => new URL(e.name).origin !== location.origin).length,
  );
  expect(foreign).toBe(0);
});

test('shows the offline status and the build', async ({ page }) => {
  await page.goto('./');
  await expect(trust(page, 'offline')).toHaveText('готов');
  await expect(trust(page, 'version')).toHaveText(/^\d+\.\d+\.\d+ · \S+$/);
});

test('"Как это проверить?" in the trust panel opens the security page', async ({ page }) => {
  await page.goto('./');
  await page.locator('.trust').getByRole('link', { name: 'Как это проверить?' }).click();
  await expect(page).toHaveURL(/#\/security$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Как это проверить');
  await expect(page.locator('pre')).toContainText("connect-src 'self'");
});
