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

test('every tool on the home page opens', async ({ page }) => {
  const tools: [string, string][] = [
    ['PDF → JPG', 'PDF в JPG'],
    ['JPG → PDF', 'JPG в PDF'],
    ['JPG → PNG', 'JPG в PNG'],
    ['Обрезать изображение', 'Обрезать изображение'],
    ['Объединить PDF', 'Объединить PDF'],
    ['Сжать PDF', 'Сжать PDF'],
  ];
  for (const [card, heading] of tools) {
    await page.goto('./');
    await page.locator('main').getByRole('link', { name: new RegExp(card) }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  }
  await page.goto('./');
  await expect(page.locator('.card--soon')).toHaveCount(0);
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
