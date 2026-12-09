import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// Service workers: Chromium only (the project runs Chromium only anyway).
test.beforeEach(async ({ page }) => {
  await page.goto('./');
  // Wait until the worker has installed (precached everything) and is active.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
});

test('precache holds the pdf.js worker, cMaps and WASM', async ({ page }) => {
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cached.some((u) => /pdf\.worker.*\.m?js$/.test(u))).toBe(true);
  expect(cached.some((u) => u.endsWith('.bcmap'))).toBe(true);
  expect(cached.some((u) => u.endsWith('.wasm'))).toBe(true);
  expect(cached.some((u) => u.endsWith('/index.html'))).toBe(true);
});

test('converts a PDF with the network switched off', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "Playwright's WebKit intercepts navigations before the service worker under any network emulation; check offline mode in real Safari by hand");
  await context.setOffline(true);
  await page.reload();
  await page.goto('./#/pdf-to-jpg');
  await page.locator('input[type="file"]').setInputFiles(fixturePath('sample-3p.pdf'));
  await expect(page.getByText('Выбрано 3 из 3')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Конвертировать и скачать ZIP' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('sample-3p_jpg.zip');
  await expect(page.locator('.result').getByText(/Готово: sample-3p_jpg\.zip/)).toBeVisible();
});
