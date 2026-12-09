import { expect, test } from './fixtures/network-guard';

test.describe('security baseline', () => {
  test('index.html and scripts are served with the CSP header', async ({ page, request, browserName }) => {
    const res = await page.goto('./');
    const headers = res!.headers();
    expect(headers['content-security-policy']).toContain("connect-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    // Firefox runs against a server without COOP (see playwright.config.ts).
    if (browserName !== 'firefox') expect(headers['cross-origin-opener-policy']).toBe('same-origin');

    const scriptSrc = await page.locator('script[type="module"]').first().getAttribute('src');
    const js = await request.get(new URL(scriptSrc!, page.url()).href);
    expect(js.headers()['content-security-policy']).toContain("connect-src 'self'");
  });

  test('every script and stylesheet carries a matching SRI hash', async ({ page, request }) => {
    await page.goto('./');
    const tags = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"], link[rel="modulepreload"]')].map((el) => ({
        url: el instanceof HTMLScriptElement ? el.src : el.href,
        integrity: el.integrity,
      })),
    );
    expect(tags.length).toBeGreaterThanOrEqual(2);
    for (const { url, integrity } of tags) {
      const body = await (await request.get(url)).body();
      const digest = await page.evaluate(async (bytes) => {
        const hash = await crypto.subtle.digest('SHA-384', new Uint8Array(bytes));
        return `sha384-${btoa(String.fromCharCode(...new Uint8Array(hash)))}`;
      }, [...body]);
      expect(integrity, url).toBe(digest);
    }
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

  test('a same-origin worker cannot POST to another host either', async ({ page, context, networkGuard, browserName }) => {
    networkGuard.expectViolation(/example\.com|connect-src/);
    // A request that got past the CSP would reach the network stack, and this route.
    let reached = false;
    await context.route('https://example.com/**', (route) => {
      reached = true;
      return route.abort();
    });
    await page.goto('./e2e/harness/index.html');
    await expect(page.locator('#status')).toHaveText('ready');
    const result = await page.evaluate(() => window.harness.probeWorkerFetch('https://example.com/upload'));
    expect(reached).toBe(false);
    // WebKit blocks it too, but does not fire securitypolicyviolation inside workers.
    expect(result).toEqual({ rejected: true, violatedDirective: browserName === 'webkit' ? null : 'connect-src' });
  });
});
