import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures/network-guard';

// Runs only through playwright.container.config.ts, against the Docker image
// (the Go server with the production build): headers, MIME types, gzip and
// caching as users get them, which `vite preview` does not show.

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

async function convertSample(page: import('@playwright/test').Page) {
  await page.goto('./#/pdf-to-jpg');
  await page.locator('input[type="file"]').setInputFiles(fixturePath('sample-3p.pdf'));
  await expect(page.getByText('Выбрано 3 из 3')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sample-3p_jpg.zip');
}

test('the page comes with the CSP header and converts a PDF', async ({ page }) => {
  const response = await page.goto('./');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toContain("connect-src 'self'");
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  await convertSample(page);
});

test('works offline once the service worker is installed', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await convertSample(page);
});
