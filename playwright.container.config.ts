import { defineConfig, devices } from '@playwright/test';

/**
 * e2e/container.spec.ts against a running Docker image (CI job `docker`):
 *   E2E_CONTAINER_URL=http://localhost:8080/ npx playwright test -c playwright.container.config.ts
 */
const url = process.env.E2E_CONTAINER_URL;
if (!url) throw new Error('Set E2E_CONTAINER_URL to the running container, e.g. http://localhost:8080/');

export default defineConfig({
  testDir: './e2e',
  testMatch: 'container.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: url, trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'ru-RU' } }],
});
