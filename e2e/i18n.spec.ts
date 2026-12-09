import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

test.describe('browser in Romanian', () => {
  test.use({ locale: 'ro-RO' });

  test('opens in Romanian and converts', async ({ page }) => {
    await page.goto('./#/pdf-to-jpg');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF în JPG');
    await page.locator('input[type="file"]').setInputFiles(fixturePath('sample-3p.pdf'));
    await expect(page.getByText('Selectate 3 din 3')).toBeVisible();
    await expect(page.getByText('3 pagini ·')).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Convertește și descarcă ZIP' }).click()]);
    expect(download.suggestedFilename()).toBe('sample-3p_jpg.zip');
    await expect(page.locator('.result').getByText(/^Gata: sample-3p_jpg\.zip/)).toBeVisible();
  });
});

test.describe('browser in German', () => {
  test.use({ locale: 'de-DE' });

  test('falls back to English', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Convert files without uploading them');
    await expect(page).toHaveTitle(/convert files right in your browser/);
  });
});

test('the switcher changes the language, keeps the route and survives a reload', async ({ page }) => {
  await page.goto('./#/security');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Как это проверить');
  await page.getByRole('navigation', { name: 'Язык' }).getByRole('link', { name: 'EN' }).click();
  await expect(page).toHaveURL(/\?lang=en#\/security$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to verify');
  await expect(page.getByRole('navigation', { name: 'Language' }).getByRole('link', { name: 'EN' })).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to verify');
  await page.getByRole('navigation', { name: 'Language' }).getByRole('link', { name: 'RO' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cum se verifică');
});

test('?lang= works offline too', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "Playwright's WebKit intercepts navigations before the service worker under any network emulation; check offline mode in real Safari by hand");
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.goto('./?lang=ro#/pdf-to-jpg');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF în JPG');
});
