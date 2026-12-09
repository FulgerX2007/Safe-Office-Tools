import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };
import { securityHeaders } from './security/csp.ts';
import { buildDefines, buildInfo } from './vite-plugins/build-info.ts';
import { cspPlugin } from './vite-plugins/csp.ts';
import { buildInputs } from './vite-plugins/inputs.ts';
import { pdfjsAssetsPlugin } from './vite-plugins/pdfjs-assets.ts';
import { sriPlugin } from './vite-plugins/sri.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => ({
  base: './',
  // Version + commit for the trust panel.
  define: buildDefines(buildInfo(pkg.version)),
  plugins: [
    cspPlugin(),
    pdfjsAssetsPlugin(),
    sriPlugin(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'prompt',
      // Registered from src/core/sw-register.ts (no inline script: CSP).
      injectRegister: false,
      // The manifest lives in public/ and is linked from index.html.
      manifest: false,
      workbox: {
        // Precache everything the app needs offline, pdf.js resources included.
        globPatterns: ['**/*.{js,mjs,css,html,wasm,bcmap,pfb,ttf,icc,webmanifest,png,svg,woff2}'],
        // pdf.js worker and WASM decoders are larger than the 2 MiB default.
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        // No runtimeCaching: the worker never sees anything but our own assets.
      },
    }),
  ],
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
    // Same headers as production hosting (`_headers`). E2E_NO_COOP: see playwright.config.ts.
    headers: Object.fromEntries(Object.entries(securityHeaders()).filter(([name]) => !(process.env.E2E_NO_COOP === '1' && name === 'Cross-Origin-Opener-Policy'))),
  },
}));
