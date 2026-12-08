import { test as base, expect } from '@playwright/test';

export interface NetworkGuard {
  /** Declare a request/CSP violation the test triggers on purpose. */
  expectViolation(pattern: RegExp): void;
}

const CSP_CONSOLE = /Content Security Policy|\[csp-violation\]/i;

/**
 * Fails the test if anything leaves our origin, if any non-GET request is
 * made, or if the CSP reports a violation — in the page, its workers or the
 * service worker (listening on the context sees all of them).
 */
export const test = base.extend<{ networkGuard: NetworkGuard }>({
  networkGuard: [
    async ({ page, context, baseURL }, use) => {
      const origin = new URL(baseURL ?? 'http://localhost').origin;
      const expected: RegExp[] = [];
      const problems: string[] = [];
      const allowed = (text: string) => expected.some((r) => r.test(text));

      context.on('request', (req) => {
        const url = req.url();
        const { protocol } = new URL(url);
        if (protocol === 'data:' || protocol === 'blob:') return;
        if (new URL(url).origin !== origin && !allowed(url)) problems.push(`foreign request: ${req.method()} ${url}`);
        if (req.method() !== 'GET' && !allowed(url)) problems.push(`non-GET request: ${req.method()} ${url}`);
      });

      const onConsole = (text: string) => {
        if (CSP_CONSOLE.test(text) && !allowed(text)) problems.push(`CSP violation: ${text}`);
      };
      page.on('console', (msg) => onConsole(msg.text()));
      page.on('worker', (worker) => worker.on('console', (msg) => onConsole(msg.text())));

      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
          console.warn(`[csp-violation] ${e.effectiveDirective} ${e.blockedURI}`);
        });
      });

      await use({ expectViolation: (pattern) => expected.push(pattern) });

      expect(problems, 'network guard').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
