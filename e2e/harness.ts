import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect } from './fixtures/network-guard';

export function fixture(name: string): number[] {
  return [...readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)))];
}

export async function openHarness(page: Page): Promise<void> {
  await page.goto('./e2e/harness/index.html');
  await expect(page.locator('#status')).toHaveText('ready');
}
