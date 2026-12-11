# Safe Office Tools — notes for Claude

A static, client-side-only file conversion portal (TypeScript + Vite, no framework, no backend).
The product promise: **user files never leave the browser**. Every change must keep that true.

## Commands

```bash
npm run check      # tsc --noEmit + eslint + vitest (run before every commit)
npm run coverage   # vitest with 80% thresholds for src/core + src/tools
npm run e2e        # builds dist-e2e, then Playwright in Chromium, Firefox and WebKit against `vite preview` (real headers)
npm run build      # dist/ + _headers + SHA256SUMS
node scripts/make-fixtures.mjs   # regenerate e2e/fixtures/*.pdf (needs qpdf, python3 + Pillow)
npm run server                   # build + the Go server on :8080 with an access log (Go 1.27)
(cd server && go test -tags nosite ./...)   # Go server tests without a site; CI also runs them with dist/ in server/site/
docker compose up -d --build     # self-hosted Go server (FROM scratch) on :8080
# The image is published to ghcr.io/fulgerx2007/safe-office-tools by .github/workflows/image.yml (amd64 + arm64);
# deploy/synology/compose.yaml + docs/deploy/synology.md use it on a Synology NAS;
# deploy/portainer/compose.yaml + docs/deploy/portainer.md as a Portainer stack.
```

## Layout

- `src/main.ts`: app bootstrap (layout, router, service worker, trust panel).
- `src/core/`: framework-free building blocks:
  - `tools.ts`: `Tool` / `ToolRegistry`
  - `router.ts`: hash routes
  - `resources.ts`: `createScope` / `wipeAll`
  - `download.ts`
  - `sw-register.ts` + `pwa-register.ts`: the service worker
  - `request-monitor.ts`
  - `build-info.ts`
  - `zip.ts`: store-only streaming ZIP (fflate) for PDF → JPG and JPG → PNG
- `src/ui/`: shell and pages:
  - `dom.ts`: the `h()` element factory
  - `layout.ts`, `home.ts`, `security-page.ts`, `trust-panel.ts`, `format.ts`
- `src/i18n/`: dictionaries (`ru.ts` is the reference type, plus `ro.ts` and `en.ts`), `t()`, `detectLocale` (`?lang=` → browser → `en`) and `count()` for plurals.
- `src/tools/catalog.ts`: the list of tools. `src/tools/<id>/`: one folder per tool. In `pdf-to-jpg/`:
  - `view.ts`: UI with injectable `ViewDeps`
  - `pdf-loader.ts`, `render.ts`, `convert.ts`
  - `jfif.ts`, `presets.ts`, `page-range.ts`, `filenames.ts`
- In `jpg-to-pdf/`:
  - `view.ts`: UI with injectable `ViewDeps`
  - `build-pdf.ts`: pdf-lib, one page per image; JPEG bytes are embedded as-is
  - `image-info.ts`: type by magic bytes + EXIF orientation
  - `page-layout.ts`: page size, fit, and the `cm` matrix for EXIF orientations
- In `jpg-to-png/`:
  - `view.ts`: UI with injectable `ViewDeps` (one image → one PNG; several → ZIP or one by one)
  - `encode.ts`: `createImageBitmap` (applies EXIF orientation) + canvas → PNG; nothing of the JPEG's metadata is copied; checks the canvas limits of `pdf-to-jpg/presets.ts`
  - `convert.ts`: one image at a time, `ImageConvertError` names the file; `filenames.ts`: unique `.png` names
- In `crop-image/`:
  - `view.ts`: UI with injectable `ViewDeps`: one image, a canvas preview (≤1600 px) with the frame drawn on it (no inline styles: the cursor is a CSS class), ratio chips, numeric X/Y/width/height
  - `geometry.ts`: pure crop rectangle maths (fit, move, resize by handle with a locked ratio, hit test); `ratios.ts`
  - `encode.ts`: input type by magic bytes (JPEG/PNG/WebP), `createImageBitmap` (applies EXIF orientation), canvas crop → JPEG 0.92 or PNG, canvas limits checked; `filenames.ts`
- In `merge-pdf/`:
  - `view.ts`: UI with injectable `ViewDeps`
  - `merge.ts`: `inspectPdf` (page count or problem, checked on add) and `mergePdfs` (pdf-lib `copyPages`)
- In `compress-pdf/`:
  - `view.ts`: UI with injectable `ViewDeps`
  - `images.ts`: which image XObjects are safe to re-encode (`findImages`), soft masks excluded, and the DPI cap
  - `flate-image.ts`: FlateDecode + PNG predictors → RGBA (pdf-lib does not undo predictors)
  - `encode.ts`: browser JPEG encoding (`createImageBitmap` + `OffscreenCanvas`); strips APP1 so EXIF orientation is not applied
  - `compress.ts`: `analyzePdf`, `compressPdf` (replaces a stream only when the result is ≥5% smaller)
- `src/core/pdf-load.ts`: `loadPdfDocument` / `PdfLoadError` for every pdf-lib tool (encrypted, broken, not a PDF).
- `src/ui/file-list.ts`: the ordered file list (↑ ↓ ×, sort by name, picker, drop zone) shared by JPG → PDF and merge PDF (with ↑ ↓) and JPG → PNG (without).
- `src/core/filenames.ts`: `safeBaseName()` for download names. `src/core/pdf-signature.ts`: `%PDF` check.
- `security/csp.ts`: the single source of truth for CSP, the other security headers and the cache rules (`CACHE_RULES`). It feeds `vite preview` and `dist/_headers`, which Cloudflare Pages / Netlify and the Go server read.
- `server/`: the Docker image's server, its own Go module (stdlib only):
  - `site.go`: loads the embedded `dist/` (copied to `server/site/`, not in git), checks every file against `SHA256SUMS`, prepares ETags and gzip
  - `headers.go`: strict parser of the `_headers` subset that `headersFile()` writes
  - `handler.go`, `mime.go` (explicit MIME table), `main.go` (`serve`, `healthcheck`, `sums`)
  - `embed.go` / `embed_none.go`: build tag `nosite` builds and tests without a site
- `vite-plugins/`: build plugins:
  - `csp.ts`: `<meta>` + `_headers`
  - `pdfjs-assets.ts`: copies cMaps, fonts, wasm and iccs
  - `sri.ts`
  - `build-info.ts`
  - `inputs.ts`: adds the e2e harness in mode `e2e` only
- `e2e/`:
  - specs
  - `fixtures/network-guard.ts`: fails a test on any foreign or non-GET request or CSP violation
  - `harness/`: test-only page exposing pdf.js internals
- `docs/plans/`: implementation plans. Finished ones live in `docs/plans/completed/`.

## Rules

- **No network calls with user data, ever.** No new origins in the CSP, no analytics, no CDNs. Everything is served from our own origin.
- **No persistence of user data.** `localStorage`, `sessionStorage` and `indexedDB` are banned by ESLint. Keep files and passwords in memory only.
- Register every object URL, canvas or document in a `createScope()` and dispose it on unmount, so "Стереть сейчас" can wipe it.
- **No inline styles or scripts.** CSP is `style-src 'self'` and `script-src 'self'`. `h()` throws on `style`; use CSS classes in `src/styles.css`. No `innerHTML` with dynamic content.
- No dynamic `import()` in app code. A lazily loaded chunk would not be covered by SRI. That is why `pwa-register.ts` imports `workbox-window` statically instead of using `virtual:pwa-register`.
- Keep the build reproducible:
  - no `Date.now()` or random values at build time;
  - no source maps;
  - version and commit come only from `package.json` + `git describe`.
- pdf-lib's error classes do not survive transpilation, so `instanceof EncryptedPDFError` never matches. Load with `ignoreEncryption: true` and check `doc.isEncrypted` instead.
- `doc.save()` regenerates form field appearances unless `updateFieldAppearances: false`: pass it whenever the input is a user's document.
- pdf-lib stamps its own Producer on `create()`/`load()`/`save()`: always pass `updateMetadata: false` and set the metadata yourself. Never put user file names into PDF metadata.
- pdf.js + WebKit: WebCodecs `ImageDecoder` gives blank JPEG images, so `decoderOptions()` (`pdf-to-jpg/pdfjs.ts`) turns it off on WebKit (Safari, every iOS browser). Keep it when upgrading pdf.js unless the "JPEG images inside a PDF are drawn" e2e passes in WebKit without it.
- The Go server writes nothing to disk (read-only root, no tmpfs) and keeps the standard library only. A new file type in `dist/` needs a line in `server/mime.go`, or the server refuses to start. A new header or cache rule goes into `security/csp.ts`, never into Go. `e2e/container.spec.ts` runs against the image (`playwright.container.config.ts`).
- Pin exact dependency versions. The Dockerfile pins base images by digest (Dependabot updates them). `pdfjs-dist` upgrades need a full e2e run: resource paths and the wasm fallback behaviour change between majors.
- UI text exists in three languages: Russian, Romanian and English. Never hard-code UI text.
  - Add every new text to `src/i18n/ru.ts` (the reference), `ro.ts` and `en.ts`, and read it with `t()`.
  - Plurals go through `count()` (Intl.PluralRules); Romanian needs `de` from 20 on ("20 de pagini").
  - Use Romanian diacritics with a comma below (ș ț), not a cedilla.
  - Code, comments and commit messages are English.

## Testing

- Unit tests run in happy-dom. pdf.js never loads there: mock it with
  `vi.mock('pdfjs-dist', ...)` and `vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', ...)` (see `view.test.ts`, `pdf-loader.test.ts`).
  Prefer injecting dependencies (`ViewDeps`, `convert({ render, createZip })`, `startServiceWorker({ register })`) over module mocks.
- Anything that needs a real canvas, pdf.js, CSP or a service worker goes into e2e.
  - Import `test` / `expect` from `e2e/fixtures/network-guard`, never from `@playwright/test`.
  - Use `networkGuard.expectViolation(regex)` only in tests that deliberately trigger a block.
- e2e runs in three browsers. Firefox uses a second preview server without COOP (Playwright's Firefox misses load events under COOP); WebKit skips the offline specs (Playwright's network emulation pre-empts the service worker there). Check both by hand in real browsers.
- The harness lives at `/e2e/harness/`: pass `resourceBase` (the app root) to `openPdf`, or pdf.js fetches `/e2e/harness/pdfjs/…` and gets index.html with status 200. Assert resource responses with `trackPdfjsResources`, not just requests.
- Scope e2e text assertions to `.result`: messages are duplicated in an sr-only live region.
- Unit tests run in Russian, the module default; switch with `setLocale()` and restore it in `afterEach`. e2e runs Chromium with `locale: 'ru-RU'`, and `e2e/i18n.spec.ts` covers the other languages.
- `e2e/a11y.spec.ts` runs axe (WCAG 2.1 AA) on every route in ru/ro/en and on each tool with files loaded. Add new screens and states there.
- `main.test.ts` and `view.test.ts` render every screen in `en`/`ro` and fail on any Cyrillic left in text or attributes. Extend them when adding a screen.

## Adding a tool

1. Create `src/tools/<id>/index.ts` exporting a `Tool` with a kebab-case `id` (the route `#/<id>`), `status: 'ready'` and `mount(el) → unmount`.
2. Add one `registry.register(...)` line in `src/tools/catalog.ts`. Put the title, description and all UI texts into the three dictionaries; `title`/`description` are getters over `t()`.
3. Write unit tests next to the code and an e2e spec using the network guard.
