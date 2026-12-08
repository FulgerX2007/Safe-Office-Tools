import { expect, test } from './fixtures/network-guard';

test('home → tool → back', async ({ page }) => {
  await page.goto('./');
  const tools = page.getByRole('region', { name: 'Инструменты' });
  await tools.getByRole('link', { name: /PDF → JPG/ }).click();
  await expect(page).toHaveURL(/#\/pdf-to-jpg$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF в JPG');
  await expect(page.getByRole('navigation', { name: 'Инструменты' }).getByRole('link', { name: 'PDF → JPG' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Конвертация файлов без отправки на сервер');
});

test('upcoming tools are announced on the home page, not linked', async ({ page }) => {
  await page.goto('./');
  const card = page.locator('.card--soon', { hasText: 'JPG → PDF' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Скоро');
  await expect(page.getByRole('link', { name: /JPG → PDF/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Инструменты' })).not.toContainText('JPG → PDF');
});

test('unknown route falls back to home', async ({ page }) => {
  await page.goto('./#/does-not-exist');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Конвертация файлов без отправки на сервер');
});

test('security page is reachable from the header', async ({ page }) => {
  await page.goto('./');
  await page.locator('header').getByRole('link', { name: 'Как это проверить?' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Как это проверить');
});

test('no horizontal scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
