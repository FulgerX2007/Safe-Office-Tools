import { defineConfig, devices } from '@playwright/test';

/** Production headers. */
const PORT = 4173;
/**
 * The same build without Cross-Origin-Opener-Policy, for Firefox only: under
 * Playwright's Firefox automation, COOP's process swap on navigation makes
 * `page.goto` miss the load event at random. Real Firefox is unaffected and
 * production keeps COOP (security.spec.ts checks it on the other browsers).
 */
const PORT_NO_COOP = 4174;

// `npm run e2e` builds dist-e2e once; both servers only serve it.
const preview = (port: number) => `npx vite preview --mode e2e --outDir dist-e2e --port ${port} --strictPort --bypass-lock`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // Needs the Docker image: playwright.container.config.ts.
  testIgnore: 'container.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'off',
  },
  // Specs assert Russian texts; e2e/i18n.spec.ts overrides the locale per test.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'ru-RU' } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], locale: 'ru-RU', baseURL: `http://localhost:${PORT_NO_COOP}/` } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], locale: 'ru-RU' } },
  ],
  webServer: [
    { command: preview(PORT), url: `http://localhost:${PORT}/`, reuseExistingServer: !process.env.CI, timeout: 60_000 },
    { command: preview(PORT_NO_COOP), url: `http://localhost:${PORT_NO_COOP}/`, reuseExistingServer: !process.env.CI, timeout: 60_000, env: { E2E_NO_COOP: '1' } },
  ],
});
