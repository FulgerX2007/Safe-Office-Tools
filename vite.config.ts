import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
}));
