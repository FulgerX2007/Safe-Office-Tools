import { expect, test } from './fixtures/network-guard';

test.describe('security baseline', () => {
  test('index.html and scripts are served with the CSP header', async ({ page, request }) => {
    const res = await page.goto('./');
    const headers = res!.headers();
    expect(headers['content-security-policy']).toContain("connect-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');

    const scriptSrc = await page.locator('script[type="module"]').first().getAttribute('src');
    const js = await request.get(new URL(scriptSrc!, page.url()).href);
    expect(js.headers()['content-security-policy']).toContain("connect-src 'self'");
  });

  test('CSP meta is the first element of <head>', async ({ page }) => {
    await page.goto('./');
    const first = await page.evaluate(() => document.head.firstElementChild?.outerHTML ?? '');
    expect(first).toMatch(/^<meta http-equiv="Content-Security-Policy"/);
  });

  test('the page cannot POST to another host', async ({ page, networkGuard }) => {
    networkGuard.expectViolation(/example\.com|connect-src/);
    await page.goto('./');
    const result = await page.evaluate(async () => {
      let directive: string | null = null;
      document.addEventListener('securitypolicyviolation', (e) => (directive = e.effectiveDirective));
      let rejected = false;
      try {
        await fetch('https://example.com/upload', { method: 'POST', body: 'secret' });
      } catch {
        rejected = true;
      }
      await new Promise((r) => setTimeout(r, 50));
      return { rejected, directive };
    });
    expect(result).toEqual({ rejected: true, directive: 'connect-src' });
  });

  test('a same-origin worker cannot POST to another host either', async ({ page, networkGuard }) => {
    networkGuard.expectViolation(/example\.com|connect-src/);
    await page.goto('./e2e/harness/index.html');
    await expect(page.locator('#status')).toHaveText('ready');
    const result = await page.evaluate(() => window.harness.probeWorkerFetch('https://example.com/upload'));
    expect(result).toEqual({ rejected: true, violatedDirective: 'connect-src' });
  });
});
