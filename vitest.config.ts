import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'security/**/*.test.ts', 'vite-plugins/**/*.test.ts'],
    restoreMocks: true,
  },
});
