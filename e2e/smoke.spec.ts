import { expect, test } from './fixtures/network-guard';

test('portal opens and shows its title', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Safe Office Tools');
});
