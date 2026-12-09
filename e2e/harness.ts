import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { expect } from './fixtures/network-guard';

export function fixture(name: string): number[] {
  return [...readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)))];
}

export async function openHarness(page: Page): Promise<void> {
  await page.goto('./e2e/harness/index.html');
  await expect(page.locator('#status')).toHaveText('ready');
}

export interface ResourceHit {
  path: string;
  status: number;
  type: string;
}

/**
 * Responses for pdf.js resources (/pdfjs/…), with status and content type: a
 * missing file can come back as the SPA's index.html with status 200, which
 * pdf.js then silently works around.
 */
export function trackPdfjsResources(context: BrowserContext): ResourceHit[] {
  const hits: ResourceHit[] = [];
  context.on('response', (res) => {
    const { pathname } = new URL(res.url());
    if (pathname.includes('/pdfjs/')) hits.push({ path: pathname, status: res.status(), type: res.headers()['content-type'] ?? '' });
  });
  return hits;
}

/** Bytes for the harness as base64: far cheaper than a number array for large PDFs. */
export function base64(bytes: Uint8Array | number[]): string {
  return Buffer.from(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)).toString('base64');
}
