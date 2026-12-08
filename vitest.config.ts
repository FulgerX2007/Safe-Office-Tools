import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Virtual module that only exists inside a Vite build with vite-plugin-pwa.
      'virtual:pwa-register': fileURLToPath(new URL('./src/test/pwa-register-stub.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'security/**/*.test.ts', 'vite-plugins/**/*.test.ts'],
    restoreMocks: true,
  },
});
