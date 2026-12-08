import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { securityHeaders } from './security/csp.ts';
import { cspPlugin } from './vite-plugins/csp.ts';
import { buildInputs } from './vite-plugins/inputs.ts';
import { pdfjsAssetsPlugin } from './vite-plugins/pdfjs-assets.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [cspPlugin(), pdfjsAssetsPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
    outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
    rollupOptions: { input: buildInputs(mode, root) },
  },
  worker: { format: 'es' },
  preview: {
    port: 4173,
    strictPort: true,
    // Same headers as production hosting (`_headers`).
    headers: securityHeaders(),
  },
}));
