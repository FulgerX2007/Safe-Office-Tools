import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/network-guard';

const fixturePath = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// axe's rules do not depend on the engine: one browser is enough.
test.skip(({ browserName }) => browserName !== 'chromium', 'accessibility rules are engine-independent');

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const lang of ['ru', 'ro', 'en']) {
  for (const route of ['', 'pdf-to-jpg', 'jpg-to-pdf', 'jpg-to-png', 'crop-image', 'merge-pdf', 'compress-pdf', 'security']) {
    test(`${lang} #/${route}: no WCAG 2.1 AA violations`, async ({ page }) => {
      await page.goto(`./?lang=${lang}#/${route}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await audit(page)).toEqual([]);
    });
  }
}

const filled: [string, string, string[], (page: Page) => Promise<void>][] = [
  ['PDF → JPG with a file', 'pdf-to-jpg', ['sample-3p.pdf'], async (p) => void (await p.locator('.thumb').first().waitFor())],
  ['JPG → PDF with images and a skipped file', 'jpg-to-pdf', ['landscape.jpg', 'alpha.png', 'not-an-image.jpg'], async (p) => void (await p.locator('.file-item').first().waitFor())],
  ['JPG → PNG with images and a skipped file', 'jpg-to-png', ['landscape.jpg', 'photo-exif6.jpg', 'alpha.png'], async (p) => void (await p.locator('.file-item').first().waitFor())],
  ['crop with an image', 'crop-image', ['landscape.jpg'], async (p) => void (await p.locator('.crop-canvas').waitFor())],
  ['merge with a protected file flagged', 'merge-pdf', ['sample-3p.pdf', 'protected.pdf'], async (p) => void (await p.locator('.file-item--bad').waitFor())],
  ['compress with a file', 'compress-pdf', ['photos.pdf'], async (p) => void (await p.locator('.file-card').waitFor())],
];

for (const [name, route, files, ready] of filled) {
  test(`${name}: no WCAG 2.1 AA violations`, async ({ page }) => {
    await page.goto(`./#/${route}`);
    await page.locator('input[type="file"]').first().setInputFiles(files.map(fixturePath));
    await ready(page);
    expect(await audit(page)).toEqual([]);
  });
}
