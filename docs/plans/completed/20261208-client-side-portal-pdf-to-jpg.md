# Портал конвертации файлов в браузере + инструмент PDF → JPG

## Overview
- **Что делаем**: статический веб-портал Safe Office Tools. Файлы конвертируются только в браузере пользователя, бэкенда нет. Первый инструмент — PDF → JPG.
- **Какую проблему решаем**: люди боятся загружать договоры, сканы паспортов и внутренние документы на сторонние «онлайн-конвертеры». У нас документ не покидает устройство, и это можно проверить, а не просто поверить.
- **Ключевые свойства**:
  - строгий CSP **HTTP-заголовком**: на страницу, воркер pdf.js и service worker. Браузер не даст отправить данные на чужой хост ни из страницы, ни из воркера, где разбирается PDF;
  - нет CDN, аналитики и внешних шрифтов;
  - работает офлайн (PWA);
  - открытый код и воспроизводимая сборка с опубликованными SHA-256; SRI — дополнительная защита;
  - ничего не сохраняется (нет localStorage/IndexedDB для данных пользователя). «Стереть сейчас» уничтожает воркер pdf.js, освобождает ссылки на данные, отзывает Object URL и обнуляет canvas.
- **Чего мы НЕ обещаем**: «обнуление памяти». В JS строки неизменяемы, память освобождает сборщик мусора, поэтому формулировки в UI и документации честные: «мы ничего не сохраняем», «закройте вкладку — данные исчезнут».
- **Возможности PDF → JPG в MVP**:
  - все или выбранные страницы (диапазон `1-3, 5, 8-12` + чекбоксы на миниатюрах);
  - пресеты «для экрана / для печати / максимум» + тонкая настройка DPI и качества;
  - скачивание ZIP или по одной;
  - PDF с паролем (только локально).
- **Расширяемость**: реестр инструментов. Новый конвертер — модуль в `src/tools/<id>/`, который регистрируется одной строкой.

## Context (from discovery)
- Репозиторий `Safe-Office-Tools` — greenfield (только этот план), ветка `ccr-5ed30cae-gvh08t`.
- Своих правил планирования нет.
- Стек: **TypeScript + Vite + pdf.js (`pdfjs-dist` 6.5.438, закреплена точно) + `fflate`**, без UI-фреймворка (vanilla TS: меньше зависимостей, проще аудит).
- Отвергнуты: Go→WASM (+2–3 МБ, копирование пикселей между JS и Go, отрисовка всё равно через pdf.js) и PDFium-WASM (тяжело, сложнее воспроизводимая сборка).
- Макеты UI: https://claude.ai/artifact/3dJ7sdeiYsAS5bVcxfNgjQ. Выбран вариант **A «Простой мастер»** плюс элементы из **C**:
  - блок «доказательств»: запросы на чужие хосты, офлайн-статус, версия и коммит;
  - пресеты назначения;
  - «Стереть сейчас».
- **Требование к хостингу**: CSP задаётся заголовками, поэтому нужен хостинг с собственными заголовками (Cloudflare Pages / Netlify `_headers` или свой сервер). GitHub Pages не подходит.
- Ревью плана (plan-review agent) учтено полностью, все 24 замечания.
- ➕ Версии инструментов: TypeScript 6.0.3 (typescript-eslint пока не поддерживает 7.x), `@playwright/test` 1.63.0 (совпадает с предустановленным Chromium), Vite 8, Vitest 5.

## Development Approach
- **testing approach**: Regular (сначала код, затем тесты в той же задаче)
- complete each task fully before moving to the next
- make small, focused changes
- **CRITICAL: every task MUST include new/updated tests** for code changes in that task
  - tests are not optional - they are a required part of the checklist
  - write unit tests for new functions/methods
  - write unit tests for modified functions/methods
  - add new test cases for new code paths
  - update existing test cases if behavior changes
  - tests cover both success and error scenarios
- **CRITICAL: all tests must pass before starting next task** - no exceptions
- **CRITICAL: update this plan file when scope changes during implementation**
- run tests after each change
- maintain backward compatibility
- **Конвенции кода**:
  - никаких inline-атрибутов `style="…"` в шаблонах (их блокирует `style-src 'self'`). Только классы CSS и `el.style.x = …`;
  - никаких сетевых вызовов и хранилищ для данных пользователя.

## Testing Strategy
- **unit tests**:
  - Vitest (`happy-dom`), файлы `*.test.ts` рядом с кодом;
  - `pdfjs-dist` **всегда** подменяется через `vi.mock`: в happy-dom нет `DOMMatrix`/`Path2D`;
  - `virtual:pwa-register` тоже подменяется.
- **e2e tests**:
  - Playwright, каталог `e2e/`, `--trace off`;
  - **гоняются против `vite build --mode e2e && vite preview`** с теми же CSP-заголовками, что в проде. Так воркер pdf.js тестируется под настоящей политикой.
  - Режим `e2e` добавляет в сборку только тестовый стенд `e2e/harness/` (в production-сборку не попадает) — страницу, которая выставляет `openPdf`/`renderPageToJpeg` в `window` для `page.evaluate`, и пробный воркер для проверки CSP.
  - **Сетевой страж** (fixture):
    - слушает `context.on('request')`, поэтому видит запросы страницы, воркеров и service worker;
    - падает на чужом origin, на любом не-GET и на `securitypolicyviolation`;
    - ожидаемые нарушения объявляются через `networkGuard.expectViolation(/pattern/)`.
  - Офлайн-тесты — только Chromium; остальные — Chromium + Firefox + WebKit в CI, если доступны.
- **фикстуры**:
  - генерируются детерминированно скриптом `scripts/make-fixtures.mjs` (pdf-lib, dev-зависимость) и коммитятся; `protected.pdf` получается через `qpdf --encrypt` (описано в `e2e/fixtures/README.md`);
  - набор:
    - `sample-3p.pdf` (A4 книжная, A4 альбомная, страница с `/Rotate 90`);
    - `protected.pdf` (пароль `test123`);
    - `not-a-pdf.pdf` (`%PDF-1.7` + мусор);
    - `empty.pdf` (0 байт);
    - `truncated.pdf` (частично читаемый: ожидаем либо понятную ошибку, либо открытие доступных страниц — поведение фиксируется в тесте);
    - `jpx.pdf` (картинка JPEG 2000 → WASM-декодер);
    - `cjk.pdf` (текст, требующий cMaps).
- **команды**: `npm test`, `npm run e2e`, `npm run check` (tsc + eslint + unit).
- **CI** с задачи 1, расширяется в задаче 13.

## Progress Tracking
- mark completed items with `[x]` immediately when done
- add newly discovered tasks with ➕ prefix
- document issues/blockers with ⚠️ prefix
- update plan if implementation deviates from original scope
- keep plan in sync with actual work done

## Solution Overview
- **Архитектура**: SPA с hash-роутингом (`#/`, `#/pdf-to-jpg`, `#/security`) — на хостинге не нужны rewrite-правила.
- **Реестр инструментов** (`src/core/tools.ts`):
  - `Tool { id, title, description, accepts: string[], status: 'ready' | 'soon', mount(el): () => void }`;
  - главная и навигация строятся из реестра;
  - `mount` возвращает `unmount`, который освобождает ресурсы.
- **«Стереть сейчас»** реализован в роутере: `unmount` текущего инструмента → `wipeAll()` → повторный `mount`. Отдельного метода reset в интерфейсе не нужно.
- **Конвейер PDF → JPG**:
  1. `file.arrayBuffer()` (без `fetch`).
  2. `getDocument({ data, isEvalSupported: false, cMapUrl, standardFontDataUrl, wasmUrl, iccUrl? })`. URL ресурсов **абсолютные** (`new URL('pdfjs/cmaps/', location.href).href`): воркер разрешает относительные пути от своего адреса.
  3. Пароль — через `loadingTask.onPassword = (updatePassword, reason) => …`: один loadingTask, один буфер (pdf.js передаёт буфер в воркер, и повторно его использовать нельзя). `reason` = `NEED_PASSWORD` | `INCORRECT_PASSWORD`.
  4. Для каждой выбранной страницы по очереди:
     - `page.getViewport({ scale })` — размеры уже с учётом `/Rotate` и `userUnit`;
     - `page.render(...)` в один переиспользуемый canvas (сигнатура по закреплённой версии v5);
     - белый фон;
     - `canvas.toBlob('image/jpeg', q)`;
     - в заголовок JFIF прописывается плотность (DPI), чтобы печать шла в правильном размере.
  5. ZIP — `fflate.Zip` + `ZipPassThrough` (без сжатия), имена в UTF-8; или отдача по одной.
  6. Очистка: `page.cleanup()`, `pdf.destroy()` (уничтожает воркер), canvas 0×0, `revokeObjectURL`.
- **Модель безопасности**:
  - CSP (одна строка, источник правды — `security/csp.ts`):
    `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
  - Отдаётся **заголовком** на все ответы: `public/_headers` для хостинга + `preview.headers` в Vite для e2e. Дублируется `<meta>` в собранном `index.html` (без `frame-ancestors`, который мета не поддерживает) — плагин с `apply: 'build'`, поэтому dev-сервер с HMR и инлайн-стилями работает.
  - `connect-src 'self'` нужен pdf.js для cMaps/шрифтов/WASM с того же origin. Приёмника на статическом хостинге нет.
  - `'wasm-unsafe-eval'` нужен для WASM-декодеров pdf.js v5+ (JPX/ICC/JBIG2) и подтверждается фикстурой `jpx.pdf`.
  - `font-src` расширяется (например, до `data:`) только если страж поймает нарушение на реальных фикстурах.
  - `isEvalSupported: false` — без `unsafe-eval`.
  - Дополнительные заголовки: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` (камера/микрофон/геолокация выключены).
- **Индикатор сети** честно называется «Запросы на другие хосты»:
  - считает только cross-origin записи `PerformanceObserver` страницы;
  - на `#/security` прямо сказано, что это подсказка: воркер он не видит, а заблокированные CSP запросы не попадают в таймлайн. Гарантия — CSP-заголовок, проверка — DevTools → Network.

## Technical Details
- **Структура**:
  ```
  index.html
  security/csp.ts                 — CSP и прочие заголовки (единый источник)
  public/_headers                 — генерируется из security/csp.ts при сборке
  src/main.ts
  src/core/tools.ts, router.ts, resources.ts, download.ts, sw-register.ts
  src/ui/layout.ts, home.ts, trust-panel.ts, security-page.ts, styles.css
  src/tools/pdf-to-jpg/
    index.ts, view.ts, page-range.ts, presets.ts, filenames.ts,
    pdf-loader.ts, render.ts, jfif.ts, zip.ts, convert.ts
  vite-plugins/csp.ts, sri.ts, pdfjs-assets.ts
  scripts/make-fixtures.mjs, scripts/checksums.mjs
  e2e/harness/index.html, harness.ts, probe-worker.ts
  e2e/fixtures/…, e2e/fixtures/network-guard.ts
  .github/workflows/ci.yml
  ```
- **Диапазон страниц**:
  - `parsePageRange(input, pageCount): Result<number[], PageRangeError>`. Принимает `1-3, 5, 8-12`, пробелы, дубли (дедупликация); пустая строка = все страницы. Ошибки: `0`, `5-2`, выход за `pageCount`, мусор. Сообщение на русском с позицией.
  - `formatPageRange(pages)` — обратная функция для синхронизации с чекбоксами.
- **Пресеты**:
  - `screen` = 72 DPI / 0.80, `print` = 150 / 0.85 (по умолчанию), `max` = 300 / 0.95;
  - своё: DPI 50…600, качество 0.5…1.0.
- **Лимиты canvas**:
  - `canvasLimits()` по платформе: iOS/iPadOS — 16 777 216 пикселей; остальные — 100 000 000 пикселей и сторона до 16 384;
  - `clampScale(viewportAt1, dpi, limits)` уменьшает масштаб при превышении и возвращает фактический DPI;
  - размеры = `Math.floor(viewport.width/height)`;
  - UI показывает «уменьшено до N DPI».
- **Оценка размера**: `estimateBytes` — грубая эвристика для подписи «≈ N КБ на страницу».
- **JFIF DPI**: `setJfifDensity(jpegBytes, dpi)` патчит units/Xdensity/Ydensity в сегменте APP0. Если APP0 нет — оставляет как есть и не падает.
- **Имена файлов**:
  - страница — `<basename>_p<NN>.jpg` (ведущие нули по числу страниц), архив — `<basename>_jpg.zip`;
  - запрещённые в Windows/macOS символы вырезаются, кириллица сохраняется.
- **Пароль**:
  - живёт только в колбэке `onPassword`;
  - `value` поля ввода очищается сразу после передачи;
  - в атрибуты DOM и логи не попадает.
- **Миниатюры**:
  - масштаб ~0.25, лениво через `IntersectionObserver`, не больше 2 одновременно;
  - на время конвертации ставятся на паузу (общий воркер).
- **Память, честно**:
  - потоковый ZIP избавляет от второй копии, но архив всё равно целиком собирается в памяти как Blob. 200 страниц × 300 DPI могут не поместиться на телефоне.
  - UI предупреждает, если оценка больше ~500 МБ, и предлагает снизить DPI или разбить диапазон.
- **Скачивание по одной**:
  - файлы отдаются последовательно с паузой ~300 мс;
  - при выборе больше 10 страниц кнопка подсказывает ZIP: браузеры блокируют массовые скачивания;
  - Object URL отзывается через 30 с или при уничтожении scope, но не сразу после `click()`.
- **Отмена**: `AbortController`, проверяется между страницами и через `renderTask.cancel()`.
- **Прогресс**: «страница N из M» + прогресс-бар, без ETA.
- **Проверка файла**: сигнатура `%PDF` ищется в первых 1024 байтах.

## What Goes Where
- **Implementation Steps** (`[ ]` checkboxes): всё, что делается в этом репозитории — код, тесты, CI, документация.
- **Post-Completion** (без чекбоксов): подключение хостинга, ручная проверка на устройствах, внешний аудит.

## Implementation Steps

### Task 1: Каркас проекта, инструменты качества, минимальный CI

**Files:**
- Create: `package.json`, `package-lock.json`, `.nvmrc`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.gitignore`, `index.html`, `src/main.ts`, `src/main.test.ts`, `e2e/smoke.spec.ts`, `.github/workflows/ci.yml`, `LICENSE`, `README.md`

- [x] Vite + TypeScript (strict, `noUncheckedIndexedAccess`), Node закреплён в `.nvmrc`, точные версии зависимостей
- [x] Vitest (happy-dom), Playwright (`webServer` = `vite build --mode e2e && vite preview`, `--trace off`), ESLint
- [x] скрипты: `dev`, `build`, `preview`, `test`, `e2e`, `check`
- [x] минимальный `index.html` + `src/main.ts`
- [x] `ci.yml`: `npm ci` → `check` → `e2e` (Chromium)
- [x] unit: `main` монтирует приложение в `#app`; e2e smoke: страница открывается
- [x] run tests — must pass before task 2

### Task 2: CSP-заголовки, сетевой страж, тестовый стенд

**Files:**
- Create: `vite-plugins/inputs.ts`, `vite-plugins/inputs.test.ts` (➕ режимы сборки вынесены в тестируемую функцию)
- Create: `security/csp.ts`, `security/csp.test.ts`, `vite-plugins/csp.ts`, `vite-plugins/csp.test.ts`, `e2e/fixtures/network-guard.ts`, `e2e/harness/index.html`, `e2e/harness/harness.ts`, `e2e/harness/probe-worker.ts`, `e2e/security.spec.ts`
- Modify: `vite.config.ts`, `playwright.config.ts`

- [x] `security/csp.ts`: CSP и дополнительные заголовки (см. Solution Overview); функции `cspHeader()` и `cspMeta()` (без `frame-ancestors`)
- [x] `vite-plugins/csp.ts`:
  - `apply: 'build'`: `<meta http-equiv>` первым элементом `<head>`;
  - генерация `dist/_headers` для всех путей;
  - `preview.headers` — те же заголовки
- [x] режим `e2e`: стенд `e2e/harness/` добавляется в `rollupOptions.input` только при `mode === 'e2e'`; проверить, что в production-сборке его нет
- [x] `network-guard.ts`: `context.on('request')`, чужой origin / не-GET / `securitypolicyviolation` → падение; `expectViolation(regex)` для намеренных нарушений; подключить ко всем e2e
- [x] unit: `cspMeta` не содержит `frame-ancestors`; плагин вставляет мету первой в `<head>` и пишет `_headers`
- [x] e2e:
  - ответы `index.html` и `*.js` содержат CSP-заголовок;
  - `fetch('https://example.com', {method:'POST'})` со страницы отклоняется, и приходит `securitypolicyviolation` с `connect-src`;
  - то же **из пробного воркера** стенда;
  - production-`dist` не содержит `harness`
- [x] run tests — must pass before task 3

### Task 3: Реестр инструментов, роутер и оболочка портала (вариант A)

**Files:**
- Create: `src/core/tools.ts`, `src/core/tools.test.ts`, `src/core/router.ts`, `src/core/router.test.ts`, `src/ui/layout.ts`, `src/ui/layout.test.ts`, `src/ui/home.ts`, `src/styles.css`, `e2e/portal.spec.ts`
- Create: `src/ui/dom.ts`, `src/ui/dom.test.ts` (➕ фабрика элементов, запрещает `style`), `src/ui/security-page.ts` (➕ заглушка до задачи 12), `src/tools/catalog.ts` (➕ список инструментов), `src/tools/pdf-to-jpg/index.ts` (➕ заглушка до задачи 10)
- Modify: `src/main.ts`

- [x] `tools.ts`: `Tool`, `registerTool`, `listTools`, `getTool`; ошибка при дубликате id
- [x] `router.ts`:
  - hash-роутинг; при смене маршрута — `unmount` предыдущего;
  - неизвестный маршрут → главная;
  - `remount()` для «Стереть сейчас» (сам wipe подключается в задаче 4)
- [x] `layout.ts`:
  - шапка с навигацией из реестра (`soon` — неактивно, «скоро»);
  - полоса гарантий, «Как это проверить?»;
  - футер «Мы ничего не сохраняем» + кнопка «Стереть сейчас»
- [x] `home.ts` + `styles.css`:
  - стиль по макету A: системный стек или локальный Inter из `public/fonts/`, бирюзовый акцент;
  - адаптив до 360px, цели касания ≥ 44px;
  - без `style=` в шаблонах
- [x] unit: реестр (успех, дубликат, неизвестный id), роутер (переходы, unmount, неизвестный hash, `remount`), layout строит навигацию из реестра
- [x] e2e: главная → карточка → `#/pdf-to-jpg` → «Назад»; на мобильной ширине навигация переносится; страж зелёный
- [x] run tests — must pass before task 4

### Task 4: Управление ресурсами, скачивание, «Стереть сейчас»

**Files:**
- Create: `src/core/resources.ts`, `src/core/resources.test.ts`, `src/core/download.ts`, `src/core/download.test.ts`
- Modify: `src/core/router.ts`, `src/ui/layout.ts`

- [x] `resources.ts`: `createScope()` → `objectUrl(blob)`, `onDispose(fn)`, `dispose()`; глобальный `wipeAll()`
- [x] `download.ts`:
  - `downloadBlob(name, blob, scope)`: временный `<a download>`, URL отзывается через 30 с или при `dispose` scope;
  - `downloadSequential(files, scope, delayMs = 300)`
- [x] «Стереть сейчас» → `router.remount()` = `unmount` → `wipeAll()` → `mount`
- [x] unit:
  - `dispose` отзывает все URL и вызывает все хуки, даже если один бросил исключение; повторный `dispose` безопасен;
  - `downloadBlob` (fake timers): ссылка с правильным именем, URL не отзывается сразу, отзывается через 30 с;
  - `downloadSequential` выдерживает паузу
- [x] unit: «Стереть сейчас» на инструменте-заглушке — `unmount`, затем `wipeAll`, затем `mount`
- [x] run tests — must pass before task 5

### Task 5: Диапазон страниц, пресеты, лимиты canvas, имена файлов

**Files:**
- Create: `src/tools/pdf-to-jpg/page-range.ts`, `page-range.test.ts`, `presets.ts`, `presets.test.ts`, `filenames.ts`, `filenames.test.ts`

- [x] `parsePageRange` / `formatPageRange` с `PageRangeError`
- [x] `presets.ts`: пресеты, `canvasLimits(ua)`, `clampScale`, `estimateBytes`
- [x] `filenames.ts`: `pageFileName`, `zipFileName`, санитизация
- [x] табличные тесты диапазона: пусто, одиночные, диапазоны, пробелы, дубли, `0`, обратный, выход за предел, мусор; round-trip
- [x] тесты `clampScale`:
  - A4@300 на десктопе не уменьшается;
  - A4@600 на iOS уменьшается и возвращает фактический DPI;
  - огромная страница уменьшается везде;
  - округление `Math.floor` (A4@150 → 1240×1753, т. к. 841,89 × 150/72 = 1753,9)
- [x] тесты имён: ведущие нули (9/10/100 страниц), запрещённые символы, кириллица
- [x] run tests — must pass before task 6

### Task 6: Загрузка PDF через pdf.js (ресурсы, пароль, фикстуры)

**Files:**
- Create: `src/tools/pdf-to-jpg/pdfjs.ts` (➕ единая настройка pdf.js), `vite-plugins/pdfjs-assets.test.ts`, `e2e/harness.ts` (➕ хелперы стенда)
- Create: `src/tools/pdf-to-jpg/pdf-loader.ts`, `pdf-loader.test.ts`, `vite-plugins/pdfjs-assets.ts`, `scripts/make-fixtures.mjs`, `e2e/fixtures/*.pdf`, `e2e/fixtures/README.md`, `e2e/pdf-loader.spec.ts`
- Modify: `e2e/harness/harness.ts`, `package.json`

- [x] закрепить точную версию `pdfjs-dist` (6.5.438)
- [x] `pdfjs-assets.ts` копирует **все** каталоги ресурсов, которые принимает `getDocument` этой версии (`cmaps/`, `standard_fonts/`, `wasm/`, `iccs/` при наличии), в `dist/pdfjs/`; воркер — через `?url`
- [x] `openPdf(file, { askPassword, signal })`:
  - абсолютные URL ресурсов, `isEvalSupported: false`;
  - `loadingTask.onPassword` с повтором при `INCORRECT_PASSWORD`;
  - отмена ввода → `PdfCancelledError`;
  - нечитаемый файл → `PdfInvalidError` с понятным текстом
- [x] `make-fixtures.mjs` + `qpdf` → набор фикстур из Testing Strategy; описать генерацию
- [x] выставить `openPdf` в стенде
- [x] unit (`vi.mock('pdfjs-dist')`):
  - успех, пароль с первой попытки, неверный → верный;
  - отмена ввода;
  - `getDocument` вызывается **один раз** с одним буфером;
  - битый файл
- [x] e2e через стенд:
  - все фикстуры открываются (или ожидаемо отвергаются: `not-a-pdf`, `empty`), число страниц верное;
  - `jpx.pdf` и `cjk.pdf` проходят без нарушений CSP — подтверждает `'wasm-unsafe-eval'` и нужный `font-src`. По итогам поправить `security/csp.ts`
- [x] run tests — must pass before task 7

- ➕ Находки:
  - в pdf.js 6 нет опции `isEvalSupported` (eval не используется), а `disableWorkerRendering: true` задан явно;
  - без `'wasm-unsafe-eval'` pdf.js **молча** переключается на медленный JS-декодер (`*_nowasm_fallback.js`). Директива оставлена ради скорости, e2e проверяет, что запасной декодер не грузится;
  - движок JS для PDF (`quickjs*`) в сборку не копируется: скриптинг не используется;
  - `protected.pdf` при каждой генерации разный (у AES-256 случайный ключ файла), остальные фикстуры побайтно стабильны;
  - `font-src 'self'` хватает: нарушений на фикстурах нет.

### Task 7: Рендер страницы в JPEG с DPI в заголовке

**Files:**
- Create: `src/tools/pdf-to-jpg/render.ts`, `render.test.ts`, `jfif.ts`, `jfif.test.ts`, `e2e/render.spec.ts`
- Modify: `e2e/harness/harness.ts`

- [x] `renderPageToJpeg(page, { dpi, quality, canvas, signal })`:
  - `getViewport` + `clampScale`, белый фон, `page.render` по сигнатуре v5;
  - `toBlob`, затем `setJfifDensity`;
  - результат `{ blob, width, height, effectiveDpi }`
- [x] `renderThumbnail(page, canvas)` (~0.25); один переиспользуемый canvas; `page.cleanup()`
- [x] `jfif.ts`: `setJfifDensity(bytes, dpi)`
- [x] unit (моки): масштаб для 72/150/300, `effectiveDpi` при уменьшении, отмена через `signal`, `toBlob → null` → ошибка
- [x] unit `jfif`: патчит APP0; ➕ без APP0 **вставляет** его (полезнее, чем оставлять без DPI); не-JPEG → ошибка
- [x] e2e через стенд:
  - стр. 1 `sample-3p.pdf` @150 → `FFD8`, 1240×1753, плотность 150, белый фон в JFIF;
  - альбомная и повёрнутая страницы: ширина больше высоты
- [x] run tests — must pass before task 8

- ➕ `releaseCanvas()` (canvas → 0×0) добавлен здесь, используется в задаче 10.

### Task 8: Сборка ZIP

**Files:**
- Create: `src/tools/pdf-to-jpg/zip.ts`, `zip.test.ts`

- [x] `createZipBuilder()`: `fflate.Zip` + `ZipPassThrough`, `add(name, blob)` (через `arrayBuffer()`), `finish(): Promise<Blob>`; при отмене билдер просто выбрасывается
- [x] Blob страницы отпускается после добавления
- [x] тесты:
  - `unzipSync` → имена, содержимое и порядок совпадают;
  - кириллическое имя записано в UTF-8 (установлен бит 11 флагов)
- [x] run tests — must pass before task 9

- ➕ Дополнительные тесты: порядок сохраняется и без `await` у `add()`; метод сжатия 0 (store); `add()` после `finish()` → ошибка.

### Task 9: Оркестратор конвертации

**Files:**
- Create: `src/tools/pdf-to-jpg/convert.ts`, `convert.test.ts`

- [x] `convert({ pdf, pages, dpi, quality, output: 'zip' | 'files', signal, onProgress })`:
  - страницы последовательно;
  - `onProgress({ done, total, current })`
- [x] `'zip'` → Blob; `'files'` → `{ name, blob }[]`
- [x] отмена прерывает текущий рендер, отпускает созданные Blob-ы и бросает `AbortError`
- [x] тесты (моки render/zip): порядок, события прогресса, оба вывода, отмена посередине, ошибка на странице N → ошибка с номером страницы
- [x] run tests — must pass before task 10

- ➕ Результат также возвращает список уменьшенных страниц и минимальный достигнутый DPI — для предупреждения в UI.

### Task 10: UI инструмента PDF → JPG (вариант A + элементы C)

**Files:**
- Create: `src/ui/format.ts`, `src/ui/format.test.ts` (➕ размеры и русские окончания)
- Create: `src/tools/pdf-to-jpg/index.ts`, `view.ts`, `view.test.ts`, `e2e/pdf-to-jpg.spec.ts`
- Modify: `src/main.ts`, `src/styles.css`

- [x] зона перетаскивания + `<input type="file" accept="application/pdf">`; `%PDF` ищется в первых 1024 байтах
- [x] карточка файла: имя, страницы, размер, «защищён паролем»; «Заменить файл», «Очистить»
- [x] форма пароля: `type=password`, `autocomplete=off`; после отправки поле очищается; сообщение о неверном пароле
- [x] пресеты-карточки + раскрывающаяся «Тонкая настройка»:
  - DPI 72/150/300/своё, качество;
  - оценка размера;
  - предупреждения «уменьшено до N DPI» и «может не хватить памяти»
- [x] диапазон ↔ чекбоксы миниатюр (в обе стороны), «Выбрать все / Снять выбор», ленивые миниатюры с паузой на время конвертации
- [x] панель действий:
  - «Выбрано N из M», «Конвертировать и скачать ZIP»;
  - «Скачать по одной» (при >10 подсказка про ZIP, последовательная отдача);
  - прогресс «страница N из M», «Отменить»
- [x] `unmount` освобождает документ (`pdf.destroy()`), canvas (0×0) и URL через scope
- [x] доступность: метки, `aria-live` для прогресса и ошибок, клавиатура
- [x] unit view:
  - синхронизация диапазон ↔ чекбоксы;
  - ошибка диапазона у поля;
  - пресет меняет DPI/качество;
  - кнопка выключена при 0 страниц;
  - поле пароля очищается
- [x] e2e:
  - `sample-3p.pdf` → ZIP из 3 JPG (имена, `FFD8`);
  - диапазон `2` → «по одной» → 1 файл;
  - `protected.pdf`: неверный → верный пароль;
  - `not-a-pdf.pdf` → понятная ошибка;
  - «Отменить» посреди конвертации;
  - «Стереть сейчас» → пустое состояние
- [x] run tests — must pass before task 11

- ⚠️➕ e2e нашёл гонку при отмене: если клик «Отменить» приходил после рендера, код ждал `canvas.toBlob`, а Chromium кодирует большие canvas в простое и может тянуть с колбэком секундами. Исправлено: ожидание `toBlob` прерывается сигналом отмены (юнит-тест + тест отмены прогнан 15 раз подряд).
- ➕ На ширине телефона пункты «скоро» скрыты в шапке (они есть на главной).

### Task 11: Офлайн-режим (PWA)

**Files:**
- Modify: `vite.config.ts`, `package.json`, `src/main.ts`
- Create: `public/manifest.webmanifest`, `public/icons/*`, `src/core/sw-register.ts`, `src/core/sw-register.test.ts`, `e2e/offline.spec.ts`

- [x] `vite-plugin-pwa`:
  - `generateSW`, `injectRegister: false`, `registerType: 'prompt'`;
  - явные `workbox.globPatterns` (`js,mjs,css,html,wasm,bcmap,pfb,ttf,icc,webmanifest,png,svg,woff2`), увеличенный `maximumFileSizeToCacheInBytes`;
  - без `runtimeCaching`
- [x] `_headers` отдаёт CSP и на `sw.js`
- [x] `sw-register.ts`:
  - регистрация через `virtual:pwa-register`;
  - уведомление «Доступна новая версия — обновить»;
  - статус `offlineReady` для блока доверия
- [x] unit (мок `virtual:pwa-register`): без поддержки SW не падает; `onNeedRefresh` показывает уведомление; `onOfflineReady` выставляет статус
- [x] e2e (только Chromium):
  - precache содержит воркер pdf.js, хотя бы один `.bcmap` и `.wasm` (`caches` + `match`);
  - `setOffline(true)` → перезагрузка → конвертация `sample-3p.pdf` работает
- [x] run tests — must pass before task 12

➕ Сделано сверх плана: `_headers` дополнительно отдаёт `Cache-Control: no-cache` для `/sw.js` (иначе пользователи застревают на старой версии); иконки отрисованы из `public/icons/icon.svg` через Chromium; манифест лежит в `public/`, плагину передан `manifest: false`. Precache: 198 файлов, ~4.5 МБ. Проверено, что офлайн-e2e падает, если снять регистрацию воркера.

### Task 12: Блок доверия и страница «Как это проверить»

**Files:**
- Create: `src/ui/trust-panel.ts`, `trust-panel.test.ts`, `src/ui/security-page.ts`, `e2e/trust.spec.ts`
- Modify: `src/ui/layout.ts`, `src/main.ts`, `vite.config.ts`

- [x] `trust-panel.ts`:
  - «Запросы на другие хосты: N» (только cross-origin записи `PerformanceObserver`; при N > 0 — список хостов);
  - «Офлайн: готов / нет» из `sw-register`;
  - версия и коммит из `git describe`, вшитые через `define`
- [x] `security-page.ts` (`#/security`):
  - что происходит с файлом;
  - CSP-заголовок — главная гарантия, счётчик — подсказка (и почему);
  - проверка через DevTools → Network и при отключённой сети;
  - сверка SHA256SUMS с релизом (главная проверка), SRI — дополнительная защита;
  - ссылка на исходники
- [x] unit:
  - cross-origin запись увеличивает счётчик и показывает хост;
  - same-origin загрузка cMap **не** считается;
  - без `PerformanceObserver` — нейтральный статус, а не ложный «0»
- [x] e2e: после конвертации счётчик = 0; `#/security` открывается из шапки
- [x] run tests — must pass before task 13

➕ Счётчик вынесен в `src/core/request-monitor.ts` (панель только отображает); версия = `package.json` + `git describe --tags --always --dirty` (`vite-plugins/build-info.ts`, вне git — `unknown`). Панель живёт в подвале (`renderLayout({ trust })`). Добавлен unit-тест страницы `#/security` (CSP в `<pre>` берётся из `security/csp.ts`, то есть совпадает с реальным заголовком). e2e дополнительно сверяет счётчик с `performance.getEntriesByType('resource')`.

### Task 13: Воспроизводимая сборка, SRI, полный CI

**Files:**
- Create: `vite-plugins/sri.ts`, `vite-plugins/sri.test.ts`, `scripts/checksums.mjs`
- Modify: `vite.config.ts`, `package.json`, `.github/workflows/ci.yml`, `README.md`

- [x] `sri.ts`:
  - `transformIndexHtml` с `order: 'post'` читает финальный `ctx.bundle`;
  - `integrity="sha384-…"` на `<script>`, `<link rel=stylesheet>`, `<link rel=modulepreload>`;
  - без `crossorigin` (тот же origin);
  - код приложения без динамических `import()`
- [x] детерминизм:
  - `build.sourcemap: false`;
  - версия и коммит только из git, без `Date`;
  - `scripts/checksums.mjs` → `dist/SHA256SUMS`
- [x] CI:
  - `npm ci` → `check` → `build` → `e2e`;
  - вторая чистая сборка в **другом каталоге** → сравнение `SHA256SUMS`;
  - артефакт `dist` + `SHA256SUMS`;
  - `npm audit --omit=dev` как отчёт, не блокирует
- [x] тесты `sri`: integrity совпадает с содержимым, modulepreload покрыт, внешние URL не трогаются, повторный прогон идемпотентен
- [x] локально: сборки в двух каталогах дают одинаковые хэши
- [x] run tests — must pass before task 14

⚠️ `virtual:pwa-register` грузит `workbox-window` динамическим `import()` — отдельный чанк без SRI. Заменён на свой `src/core/pwa-register.ts` со статическим импортом (`workbox-window` перенесён в `dependencies`); в бандле остался один JS-чанк. Единственный оставшийся `import()` — запасной путь pdf.js (`_setupFakeWorkerGlobal`) к собственному воркеру; воркеры SRI не поддерживают, их покрывает `SHA256SUMS`.
➕ SRI считает пути относительно самой HTML-страницы (нужно для `e2e/harness/index.html`); неизвестный локальный файл — ошибка сборки, а не тихий пропуск. e2e сверяет `integrity` с SHA-384 реально отданных байтов. Локально: две сборки в разных каталогах → `SHA256SUMS` идентичны (210 файлов), абсолютных путей в `dist` нет.

### Task 14: Verify acceptance criteria
- [x] требования из Overview реализованы: диапазон, пресеты/DPI/качество, ZIP/по одной, пароль, CSP заголовком (включая воркер), офлайн, SHA256SUMS/SRI, «Стереть сейчас»
- [x] крайние случаи:
  - 1 страница и 200+ страниц (предупреждение о памяти, отмена);
  - огромная страница (уменьшение DPI);
  - повёрнутые страницы, JPX, CJK;
  - неверный пароль, не-PDF, пустой файл
- [x] `npm run check`
- [x] `npm run e2e`
- [x] покрытие unit-тестами `src/core` и `src/tools` ≥ 80% (`vitest --coverage`)

Результат проверки:

| Требование / случай | Где проверено |
|---|---|
| Диапазон страниц | `page-range.test.ts`, `view.test.ts`, e2e «one page, one by one», «thumbnails» |
| Пресеты / DPI / качество | `presets.test.ts`, `view.test.ts`, e2e `render.spec.ts` (размер, JFIF DPI, качество) |
| ZIP / по одной | `zip.test.ts`, `convert.test.ts`, e2e (распаковка ZIP, одиночная загрузка) |
| Пароль (неверный → верный) | `pdf-loader.test.ts`, `view.test.ts`, e2e |
| CSP заголовком, включая воркер | e2e `security.spec.ts` (страница и воркер не могут POST наружу) |
| Офлайн | e2e `offline.spec.ts` (precache + конвертация без сети) |
| SHA256SUMS / SRI | `sri.test.ts`, e2e SRI, две сборки в разных каталогах (локально и в CI) |
| «Стереть сейчас» | `main.test.ts`, e2e |
| 1 страница | e2e `trust.spec.ts` (`cjk.pdf`) |
| 250 страниц: предупреждение о памяти, отмена | ➕ `view.test.ts`, ➕ e2e с новой фикстурой `many-250p.pdf` (5/5 прогонов) |
| Огромная страница → уменьшение DPI | `presets.test.ts`, `render.test.ts`, `convert.test.ts`, `view.test.ts` |
| Повёрнутые страницы, JPX, CJK | e2e `render.spec.ts`, `pdf-loader.spec.ts` |
| Неверный пароль, не-PDF, пустой файл | e2e (➕ пустой файл через UI) |

`npm run check`: 250 unit-тестов. `npm run e2e`: 39. Покрытие `src/core` + `src/tools`: 93.9% statements / 86.2% branches / 92.0% functions / 96.2% lines. ➕ Порог 80% закреплён в `vitest.config.ts` (`npm run coverage`, шаг в CI). ➕ Добавлены тесты `pwa-register.ts` (покрытие было 10%).

### Task 15: [Final] Update documentation
- [x] README.md:
  - что это и модель безопасности: заголовки, требование к хостингу, честные формулировки;
  - как проверить, как собрать и сверить хэши;
  - как добавить инструмент
- [x] CLAUDE.md:
  - структура и команды;
  - правила: без сетевых вызовов и хранилищ для данных пользователя, без `style=` в шаблонах;
  - `vi.mock('pdfjs-dist')` в unit-тестах;
  - регистрация инструмента
- [x] переместить план в `docs/plans/completed/`

➕ CLAUDE.md создан с нуля (его не было). README описывает и честные оговорки (CSP только заголовком, `'wasm-unsafe-eval'`, счётчик — подсказка, воркер без SRI).

## Post-Completion
*Items requiring manual intervention or external systems - no checkboxes, informational only*

**Хостинг**:
- Подключить Cloudflare Pages или Netlify (нужна поддержка `_headers`). Проверить в DevTools, что CSP пришёл заголовком на `index.html`, `pdf.worker*.mjs` и `sw.js`.
- Опционально: самохостинг внутри компании — небольшой Go-бинарник (`embed` + те же заголовки из `security/csp.ts`, экспортированные в JSON). Он только отдаёт статику, файлы на него не отправляются.
- Публиковать `SHA256SUMS` в GitHub Releases и ссылку на `#/security`.

**Ручная проверка**:
- iOS Safari, Android Chrome, Firefox, Safari macOS: 300 DPI на большом PDF, понижение DPI на iOS, скачивание ZIP и «по одной» на iOS.
- Печать JPG «для печати» — размер страницы соответствует оригиналу.
- Офлайн: установить PWA, отключить сеть, сконвертировать.
- DevTools → Network (включая воркеры): во время конвертации только статика своего origin.

**Безопасность**:
- Независимое ревью CSP и зависимостей перед публичным запуском; подписка на обновления безопасности `pdfjs-dist`.
