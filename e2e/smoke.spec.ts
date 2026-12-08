import { expect, test } from './fixtures/network-guard';

test('portal opens and shows its shell', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('link', { name: 'Safe Office Tools' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Конвертация файлов без отправки на сервер');
});
