# Портал конвертации файлов в браузере + инструмент PDF → JPG

## Overview
- **Что делаем**: статический веб-портал Safe Office Tools. Файлы конвертируются только в браузере пользователя, бэкенда нет. Первый инструмент — PDF → JPG.
- **Какую проблему решаем**: люди боятся загружать договоры, сканы паспортов и внутренние документы на сторонние «онлайн-конвертеры». У нас документ физически не покидает устройство, и это можно проверить, а не просто поверить.
- **Ключевые свойства**:
  - строгий CSP: страница технически не может отправить файл на чужой хост;
  - нет CDN, аналитики и внешних шрифтов;
  - работает офлайн (PWA);
  - открытый код и воспроизводимая сборка с опубликованными SHA-256;
  - ничего не сохраняется (нет localStorage/IndexedDB для данных), память освобождается, есть кнопка «Стереть сейчас».
- **Возможности PDF → JPG в MVP**:
  - все или выбранные страницы (диапазон `1-3, 5, 8-12` + чекбоксы на миниатюрах);
  - DPI 72/150/300 и качество JPEG, пресеты «для экрана / для печати / максимум»;
  - скачивание ZIP или по одной;
  - PDF с паролем (пароль вводится и используется только локально).
- **Расширяемость**: каркас портала с реестром инструментов. Новый конвертер — отдельный модуль в `src/tools/<id>/`, который регистрируется одной строкой.

## Context (from discovery)
- Репозиторий `Safe-Office-Tools` пустой (нет коммитов), ветка `ccr-5ed30cae-gvh08t`.
- Своих правил планирования (`planning-rules.md`) нет.
- Стек выбран: **TypeScript + Vite + pdf.js**, ZIP — `fflate`, без UI-фреймворка (vanilla TS: меньше зависимостей, проще аудит).
- Отвергнуты: Go→WASM (+2–3 МБ, копирование пикселей между JS и Go, отрисовка всё равно через pdf.js) и PDFium-WASM (тяжело, сложнее воспроизводимая сборка).
- Макеты UI: https://claude.ai/artifact/3dJ7sdeiYsAS5bVcxfNgjQ. Выбран вариант **A «Простой мастер»** плюс элементы из **C**:
  - блок «доказательств безопасности» (0 сетевых запросов, офлайн готов, версия/хэш сборки);
  - пресеты назначения вместо голых DPI (тонкая настройка раскрывается);
  - кнопка «Стереть сейчас» и подпись «мы ничего не сохраняем».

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

## Testing Strategy
- **unit tests**: Vitest (`happy-dom` для DOM-кода), файлы `*.test.ts` рядом с кодом. Обязательны в каждой задаче.
- **e2e tests**: Playwright (Chromium; Firefox и WebKit — в CI, если доступны), каталог `e2e/`, запуск с `--trace off`.
  - UI-изменения → e2e-тест в той же задаче.
  - **Сетевой страж** (общий fixture): каждый тест проверяет, что все запросы идут только на свой origin и только за статическими ассетами; ни одного POST/PUT, ни одного запроса на чужой хост.
- **фикстуры**: `e2e/fixtures/` — `sample-3p.pdf` (3 страницы, A4 + альбомная), `protected.pdf` (пароль `test123`), `broken.pdf` (обрезанный файл). Способ генерации (qpdf) описан в `e2e/fixtures/README.md`.
- **команды**: `npm test` (unit), `npm run e2e` (Playwright), `npm run check` (tsc + eslint + unit).

## Progress Tracking
- mark completed items with `[x]` immediately when done
- add newly discovered tasks with ➕ prefix
- document issues/blockers with ⚠️ prefix
- update plan if implementation deviates from original scope
- keep plan in sync with actual work done

## Solution Overview
- **Архитектура**: одностраничное приложение. Hash-роутинг (`#/`, `#/pdf-to-jpg`, `#/security`) — работает на любом статическом хостинге без настройки rewrite.
- **Реестр инструментов** (`src/core/tools.ts`):
  - интерфейс `Tool { id, title, description, accepts: string[], status: 'ready' | 'soon', mount(el): () => void }`;
  - главная и навигация строятся из реестра;
  - `mount` возвращает функцию `unmount`, которая обязана освободить ресурсы.
- **Конвейер PDF → JPG**:
  1. `File` → `ArrayBuffer` (через `file.arrayBuffer()`, без `fetch`).
  2. `pdfjs.getDocument({ data, password?, isEvalSupported: false, ... })`; парсинг идёт в pdf.js-воркере.
  3. Для каждой выбранной страницы по очереди: `page.render` в один переиспользуемый `<canvas>` с масштабом `dpi / 72`; фон заливается белым (у JPEG нет альфы).
  4. `canvas.toBlob('image/jpeg', quality)` — нативный кодировщик браузера.
  5. Результаты складываются в `fflate` ZIP без сжатия (`level: 0`, JPEG уже сжат) или отдаются по одному.
  6. `pdf.destroy()`, `page.cleanup()`, `URL.revokeObjectURL`, обнуление canvas.
- **Модель безопасности**:
  - CSP в `<meta>`: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`.
  - `connect-src 'self'` вместо `'none'`: pdf.js подгружает cMaps и стандартные шрифты из бандла через `fetch` с того же origin. На статическом хостинге принимающего обработчика нет. E2E-страж проверяет, что во время конвертации запрашиваются только известные статические пути.
  - `'wasm-unsafe-eval'` нужен только если выбранная версия pdf.js использует WASM-декодеры (JPX/JBIG2). Проверить в задаче 6 и убрать, если не нужен.
  - `isEvalSupported: false` — без `unsafe-eval`.
  - Нет `localStorage` и `IndexedDB` для пользовательских данных. Service Worker кеширует только ассеты приложения, никогда — пользовательские файлы.
  - `<meta name="referrer" content="no-referrer">`.
  - `frame-ancestors` в `<meta>` не работает — это заголовок хостинга (см. Post-Completion).

## Technical Details
- **Структура**:
  ```
  index.html
  src/main.ts                     — точка входа, регистрация инструментов, роутер
  src/core/tools.ts               — Tool, registry
  src/core/router.ts              — hash-роутер
  src/core/resources.ts           — трекер Object URL / cleanup-хуков, wipeAll()
  src/core/download.ts            — downloadBlob(name, blob)
  src/ui/layout.ts                — шапка, навигация, полоса гарантий, футер «Стереть сейчас»
  src/ui/trust-panel.ts           — блок доказательств (счётчик запросов, офлайн, версия/хэш)
  src/ui/home.ts                  — главная: карточки инструментов
  src/ui/security-page.ts         — «Как это проверить»
  src/styles.css
  src/tools/pdf-to-jpg/index.ts   — Tool + mount/unmount
  src/tools/pdf-to-jpg/page-range.ts
  src/tools/pdf-to-jpg/presets.ts
  src/tools/pdf-to-jpg/pdf-loader.ts
  src/tools/pdf-to-jpg/render.ts
  src/tools/pdf-to-jpg/zip.ts
  src/tools/pdf-to-jpg/convert.ts — оркестратор: очередь, прогресс, отмена
  src/tools/pdf-to-jpg/view.ts    — DOM-представление
  src/tools/pdf-to-jpg/filenames.ts
  e2e/…, e2e/fixtures/…
  vite-plugins/sri.ts             — integrity-атрибуты
  .github/workflows/ci.yml
  ```
- **Диапазон страниц** — `parsePageRange(input: string, pageCount: number): Result<number[], RangeError>`:
  - принимает `1-3, 5, 8-12`, пробелы, дубли (дедупликация), пустую строку (= все страницы);
  - ошибки: `0`, `5-2`, `>pageCount`, мусор. Сообщение об ошибке на русском с указанием позиции.
  - Обратная функция `formatPageRange(pages: number[]): string` нужна для синхронизации с чекбоксами.
- **Пресеты**: `screen` = 72 DPI / 0.80; `print` = 150 / 0.85 (по умолчанию); `max` = 300 / 0.95. Пользовательские DPI — 50…600, качество — 0.5…1.0.
- **Ограничение размера canvas**: `clampScale(wPt, hPt, dpi)` уменьшает масштаб, если `w*h > 16_777_216` пикселей (лимит iOS Safari) или сторона больше 16384. UI показывает предупреждение «уменьшено до N DPI».
- **Оценка размера**: `estimateBytes(pages, dpi, quality)` — грубая эвристика для подписи «≈ N КБ на страницу». Без претензии на точность.
- **Имена файлов**: `<basename>_p<NN>.jpg` с ведущими нулями по числу страниц; ZIP — `<basename>_jpg.zip`. Из имени убираются символы, запрещённые в Windows/macOS.
- **Пароль**:
  - `PasswordException` с кодом `NEED_PASSWORD` или `INCORRECT_PASSWORD` → форма ввода, повторная попытка;
  - пароль живёт только в замыкании загрузки, после открытия обнуляется; в DOM-атрибуты он не попадает.
- **Миниатюры**: рендер в масштабе ~0.25 лениво (`IntersectionObserver`), не больше 2 параллельно.
- **Память**: при больших документах ZIP собирается потоково (`fflate.Zip` + `ZipPassThrough`), Blob-ы страниц отпускаются сразу после добавления в архив.
- **Отмена**: `AbortController`, проверяется между страницами и через `renderTask.cancel()`.
- **Счётчик сетевых запросов** в блоке доверия: `PerformanceObserver({ type: 'resource' })` считает запросы после загрузки файла. Должен показывать 0. Если там не 0, показываем, куда были запросы — это честнее.

## What Goes Where
- **Implementation Steps** (`[ ]` checkboxes): всё, что делается в этом репозитории — код, тесты, CI, документация.
- **Post-Completion** (без чекбоксов): настройка хостинга и заголовков, ручная проверка на устройствах, публичный аудит.

## Implementation Steps

### Task 1: Каркас проекта и инструменты качества

**Files:**
- Create: `package.json`, `package-lock.json`, `.nvmrc`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.gitignore`, `index.html`, `src/main.ts`, `src/main.test.ts`, `e2e/smoke.spec.ts`, `LICENSE`, `README.md`

- [ ] инициализировать Vite + TypeScript (strict, `noUncheckedIndexedAccess`), закрепить версию Node в `.nvmrc`, точные версии зависимостей (без `^`)
- [ ] настроить Vitest (happy-dom), Playwright (Chromium, `--trace off` в скрипте `e2e`), ESLint
- [ ] скрипты: `dev`, `build`, `preview`, `test`, `e2e`, `check`
- [ ] минимальный `index.html` + `src/main.ts`, рендерящий заголовок
- [ ] unit-тест: `main` монтирует приложение в `#app`
- [ ] e2e smoke: страница открывается, заголовок виден
- [ ] run tests — must pass before task 2

### Task 2: Базовая безопасность — CSP, отсутствие внешних ресурсов, сетевой страж

**Files:**
- Modify: `index.html`
- Create: `e2e/fixtures/network-guard.ts`, `e2e/security.spec.ts`

- [ ] добавить CSP-`<meta>` (см. Solution Overview), `referrer`=`no-referrer`, без внешних шрифтов и CDN
- [ ] создать Playwright-fixture `networkGuard`: собирает все запросы и падает на чужом origin, на любом не-GET и на `securitypolicyviolation` в консоли
- [ ] подключить fixture ко всем e2e-тестам (расширенный `test`)
- [ ] e2e: CSP присутствует; `fetch('https://example.com', {method:'POST'})` из страницы блокируется
- [ ] e2e: на загруженной странице нет запросов на сторонние хосты
- [ ] run tests — must pass before task 3

### Task 3: Реестр инструментов, роутер и оболочка портала (вариант A)

**Files:**
- Create: `src/core/tools.ts`, `src/core/tools.test.ts`, `src/core/router.ts`, `src/core/router.test.ts`, `src/ui/layout.ts`, `src/ui/home.ts`, `src/ui/layout.test.ts`, `src/styles.css`, `e2e/portal.spec.ts`
- Modify: `src/main.ts`

- [ ] `tools.ts`: интерфейс `Tool`, `registerTool`, `listTools`, `getTool`; ошибка при дубликате id
- [ ] `router.ts`: hash-роутинг; при смене маршрута вызывает `unmount` предыдущего инструмента; неизвестный маршрут → главная
- [ ] `layout.ts`: шапка с навигацией из реестра (`soon` — неактивные пункты с подписью «скоро»), полоса гарантий, ссылка «Как это проверить?», футер «Мы ничего не сохраняем» + «Стереть сейчас»
- [ ] `home.ts`: карточки инструментов; стили по макету A (Inter из локальных файлов `public/fonts/` или системный стек, бирюзовый акцент), адаптив до 360px, клики ≥ 44px
- [ ] unit-тесты: реестр (успех, дубликат, неизвестный id), роутер (переходы, unmount, неизвестный hash), layout (навигация строится из реестра)
- [ ] e2e: главная → клик по карточке → `#/pdf-to-jpg`; «Назад» возвращает; на мобильной ширине навигация переносится
- [ ] run tests — must pass before task 4

### Task 4: Управление ресурсами и скачивание

**Files:**
- Create: `src/core/resources.ts`, `src/core/resources.test.ts`, `src/core/download.ts`, `src/core/download.test.ts`
- Modify: `src/ui/layout.ts`

- [ ] `resources.ts`: `createScope()` с методами `objectUrl(blob)`, `onDispose(fn)`, `dispose()`; глобальный `wipeAll()` освобождает все области
- [ ] `download.ts`: `downloadBlob(name, blob)` через временный `<a download>`, URL освобождается после клика
- [ ] подключить «Стереть сейчас» к `wipeAll()` + сброс текущего инструмента в начальное состояние
- [ ] тесты: `dispose` вызывает `revokeObjectURL` для каждого URL и все хуки (в том числе если один из них бросил исключение); повторный `dispose` безопасен
- [ ] тесты: `downloadBlob` создаёт ссылку с правильным именем и освобождает URL
- [ ] run tests — must pass before task 5

### Task 5: Разбор диапазона страниц и пресеты

**Files:**
- Create: `src/tools/pdf-to-jpg/page-range.ts`, `src/tools/pdf-to-jpg/page-range.test.ts`, `src/tools/pdf-to-jpg/presets.ts`, `src/tools/pdf-to-jpg/presets.test.ts`, `src/tools/pdf-to-jpg/filenames.ts`, `src/tools/pdf-to-jpg/filenames.test.ts`

- [ ] `parsePageRange` и `formatPageRange` (см. Technical Details)
- [ ] `presets.ts`: три пресета, `clampScale`, `estimateBytes`
- [ ] `filenames.ts`: `pageFileName`, `zipFileName`, санитизация
- [ ] табличные тесты `parsePageRange`: пусто, одиночные, диапазоны, пробелы, дубли, `0`, обратный диапазон, выход за предел, мусор; round-trip с `formatPageRange`
- [ ] тесты `clampScale` (обычный A4@300, огромная страница → уменьшение), `estimateBytes` монотонен по DPI и качеству
- [ ] тесты имён: ведущие нули (9/10/100 страниц), запрещённые символы, кириллица сохраняется
- [ ] run tests — must pass before task 6

### Task 6: Загрузка PDF через pdf.js (локальные ассеты, пароль)

**Files:**
- Create: `src/tools/pdf-to-jpg/pdf-loader.ts`, `src/tools/pdf-to-jpg/pdf-loader.test.ts`, `e2e/fixtures/sample-3p.pdf`, `e2e/fixtures/protected.pdf`, `e2e/fixtures/broken.pdf`, `e2e/fixtures/README.md`
- Modify: `vite.config.ts`, `index.html` (CSP при необходимости)

- [ ] подключить `pdfjs-dist` (точная версия), воркер — через `?url` из бандла; скопировать `cmaps/` и `standard_fonts/` в сборку (без CDN)
- [ ] `openPdf(file, { askPassword })`: `isEvalSupported: false`, `cMapUrl`, `standardFontDataUrl`; повторяет попытку при `NEED_PASSWORD`/`INCORRECT_PASSWORD`, при отмене ввода — `PdfCancelledError`; битый файл — `PdfInvalidError` с понятным текстом
- [ ] проверить, нужен ли `'wasm-unsafe-eval'` для выбранной версии pdf.js; поправить CSP и задокументировать
- [ ] сгенерировать фикстуры, описать генерацию в `e2e/fixtures/README.md`
- [ ] unit-тесты с моком `getDocument`: успех, пароль с первой попытки, неверный → верный пароль, отмена, битый файл; пароль не сохраняется после открытия
- [ ] e2e: в отладочном режиме открываются все три фикстуры, правильно определяется число страниц; сетевой страж зелёный
- [ ] run tests — must pass before task 7

### Task 7: Рендер страницы в JPEG

**Files:**
- Create: `src/tools/pdf-to-jpg/render.ts`, `src/tools/pdf-to-jpg/render.test.ts`, `e2e/render.spec.ts`

- [ ] `renderPageToJpeg(page, { dpi, quality, canvas, signal })`: масштаб через `clampScale`, белый фон, `toBlob('image/jpeg')`, возвращает `{ blob, width, height, downscaled }`
- [ ] `renderThumbnail(page, canvas)` — масштаб ~0.25
- [ ] переиспользование одного canvas; после работы `page.cleanup()`
- [ ] unit-тесты (моки pdf.js page/canvas): правильный масштаб для 72/150/300, флаг `downscaled`, отмена через `signal`, ошибка `toBlob` (null) → исключение
- [ ] e2e: рендер стр. 1 `sample-3p.pdf` на 150 DPI даёт JPEG (магические байты `FFD8`) ожидаемых размеров (A4 → 1240×1754 ±1); альбомная страница — ширина больше высоты
- [ ] run tests — must pass before task 8

### Task 8: Сборка ZIP

**Files:**
- Create: `src/tools/pdf-to-jpg/zip.ts`, `src/tools/pdf-to-jpg/zip.test.ts`

- [ ] `createZipBuilder()` на `fflate.Zip` + `ZipPassThrough` (без сжатия): `add(name, blob)`, `finish(): Promise<Blob>`, `abort()`
- [ ] Blob-ы страниц отпускаются после добавления
- [ ] тесты: архив распаковывается (`fflate.unzipSync`), имена и содержимое совпадают, порядок сохраняется; пустой архив; `abort` после `add` не ломает повторное использование
- [ ] run tests — must pass before task 9

### Task 9: Оркестратор конвертации (очередь, прогресс, отмена)

**Files:**
- Create: `src/tools/pdf-to-jpg/convert.ts`, `src/tools/pdf-to-jpg/convert.test.ts`

- [ ] `convert({ pdf, pages, dpi, quality, output: 'zip' | 'files', signal, onProgress })`: страницы рендерятся последовательно, `onProgress({ done, total, current, etaMs })`
- [ ] `output: 'zip'` → один Blob; `'files'` → массив `{ name, blob }`
- [ ] отмена: прерывает текущий рендер, освобождает уже созданные Blob-ы, бросает `AbortError`
- [ ] тесты (моки render/zip): порядок страниц, события прогресса, оба режима вывода, отмена посередине, ошибка на одной странице прерывает конвертацию с указанием номера страницы
- [ ] run tests — must pass before task 10

### Task 10: UI инструмента PDF → JPG (вариант A + элементы C)

**Files:**
- Create: `src/tools/pdf-to-jpg/index.ts`, `src/tools/pdf-to-jpg/view.ts`, `src/tools/pdf-to-jpg/view.test.ts`, `e2e/pdf-to-jpg.spec.ts`
- Modify: `src/main.ts`

- [ ] зона перетаскивания + `<input type="file" accept="application/pdf">`; проверка типа и сигнатуры `%PDF`
- [ ] карточка файла: имя, страницы, размер, «защищён паролем»; «Заменить файл», «Очистить»
- [ ] форма пароля (поле `type=password`, `autocomplete=off`), сообщение о неверном пароле
- [ ] пресеты-карточки «для экрана / для печати / максимум» + раскрывающаяся «Тонкая настройка» (DPI 72/150/300/своё, ползунок качества), оценка размера, предупреждение о понижении DPI
- [ ] поле диапазона ↔ чекбоксы на миниатюрах (двусторонняя синхронизация), «Выбрать все / Снять выбор», ленивые миниатюры
- [ ] панель действий: «Выбрано N из M», «Конвертировать и скачать ZIP», «Скачать по одной», прогресс-бар, «Отменить»
- [ ] `unmount` освобождает документ, canvas и URL через scope из задачи 4
- [ ] доступность: метки у всех полей, `aria-live` для прогресса и ошибок, управление с клавиатуры
- [ ] unit-тесты view: синхронизация диапазон ↔ чекбоксы, ошибка диапазона показывается у поля, выбор пресета меняет DPI/качество, кнопка блокируется при 0 выбранных страниц
- [ ] e2e: загрузка `sample-3p.pdf` → ZIP с 3 JPG (проверить имена и `FFD8`); диапазон `2` → «по одной» скачивает 1 файл; `protected.pdf`: неверный → верный пароль → успех; `broken.pdf` → понятная ошибка; «Отменить» во время конвертации; «Стереть сейчас» возвращает пустое состояние
- [ ] run tests — must pass before task 11

### Task 11: Блок доверия и страница «Как это проверить»

**Files:**
- Create: `src/ui/trust-panel.ts`, `src/ui/trust-panel.test.ts`, `src/ui/security-page.ts`, `e2e/trust.spec.ts`
- Modify: `src/ui/layout.ts`, `src/main.ts`, `vite.config.ts`

- [ ] `trust-panel.ts`: счётчик запросов (`PerformanceObserver`) после выбора файла, статус офлайн (SW активен), версия и короткий хэш коммита (вшиваются при сборке через `define`)
- [ ] `security-page.ts` (`#/security`): что происходит с файлом; как проверить DevTools → Network; как отключить сеть; как сверить SHA-256 сборки с релизом; ссылка на исходники
- [ ] unit-тесты: счётчик растёт на ресурсный запрос и показывает список хостов, если он не 0; без поддержки `PerformanceObserver` — нейтральный статус, а не ложный «0»
- [ ] e2e: после конвертации счётчик = 0; страница `#/security` открывается из шапки
- [ ] run tests — must pass before task 12

### Task 12: Офлайн-режим (PWA)

**Files:**
- Modify: `vite.config.ts`, `index.html`, `package.json`
- Create: `public/manifest.webmanifest`, `public/icons/*`, `src/core/sw-register.ts`, `src/core/sw-register.test.ts`, `e2e/offline.spec.ts`

- [ ] `vite-plugin-pwa` (generateSW): precache всех ассетов, включая воркер pdf.js, cMaps и шрифты; регистрация отдельным скриптом (без inline, совместимо с CSP)
- [ ] SW не перехватывает и не кеширует ничего, кроме ассетов приложения; `navigateFallback` → `index.html`
- [ ] уведомление «Доступна новая версия — обновить» вместо скрытого автообновления
- [ ] unit-тест `sw-register`: без поддержки SW не падает, событие обновления показывает уведомление
- [ ] e2e: первый заход → SW активен → `context.setOffline(true)` → перезагрузка → конвертация `sample-3p.pdf` работает
- [ ] run tests — must pass before task 13

### Task 13: Воспроизводимая сборка, SRI и CI

**Files:**
- Create: `vite-plugins/sri.ts`, `vite-plugins/sri.test.ts`, `scripts/checksums.mjs`, `.github/workflows/ci.yml`
- Modify: `vite.config.ts`, `package.json`, `README.md`

- [ ] плагин `sri.ts` (`transformIndexHtml`, ~30 строк, без зависимостей): `integrity="sha384-…"` и `crossorigin` на `<script>`/`<link rel=stylesheet>`
- [ ] детерминированная сборка: `SOURCE_DATE_EPOCH`, стабильные имена чанков, `npm ci`; `scripts/checksums.mjs` пишет `dist/SHA256SUMS`
- [ ] CI: `npm ci` → `check` → `build` → `e2e` → проверка, что две сборки подряд дают одинаковые `SHA256SUMS` → артефакт `dist` + `SHA256SUMS`; `npm audit --omit=dev` (high и выше — падение)
- [ ] тесты плагина: integrity считается верно, внешние URL не трогаются, повторный запуск идемпотентен
- [ ] локально: две сборки подряд дают одинаковые хэши
- [ ] run tests — must pass before task 14

### Task 14: Verify acceptance criteria
- [ ] все требования из Overview реализованы (диапазон, DPI/качество/пресеты, ZIP/по одной, пароль, CSP, офлайн, SRI/хэши, «Стереть сейчас»)
- [ ] крайние случаи: 1-страничный PDF, 200+ страниц (память, отмена), огромная страница (понижение DPI), повёрнутые страницы, неверный пароль, не-PDF файл
- [ ] полный набор: `npm run check`
- [ ] e2e: `npm run e2e`
- [ ] покрытие unit-тестами `src/core` и `src/tools` ≥ 80% (`vitest --coverage`)

### Task 15: [Final] Update documentation
- [ ] README.md: что это, модель безопасности, как проверить, как собрать и сверить хэши, как добавить новый инструмент
- [ ] CLAUDE.md: структура, команды, правило «никаких сетевых вызовов и хранилищ для пользовательских данных», как регистрировать инструмент
- [ ] переместить план в `docs/plans/completed/`

## Post-Completion
*Items requiring manual intervention or external systems - no checkboxes, informational only*

**Хостинг и заголовки**:
- Выбрать хостинг с поддержкой своих заголовков (Cloudflare Pages / Netlify — `_headers`; GitHub Pages заголовки задавать не умеет). Продублировать CSP заголовком и добавить `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`.
- Опционально: самохостинг внутри компании — маленький Go-бинарник (`embed` + заголовки безопасности). Файлы пользователей на него не отправляются, он только отдаёт статику.
- Публиковать `SHA256SUMS` в GitHub Releases, ссылку указать на странице `#/security`.

**Ручная проверка**:
- iOS Safari, Android Chrome, Firefox, Safari macOS: большой PDF на 300 DPI, лимиты canvas, скачивание ZIP на iOS.
- Офлайн: установить PWA, отключить сеть, сконвертировать.
- DevTools → Network: во время конвертации нет ни одного запроса, кроме статики.

**Безопасность**:
- Независимое ревью CSP и зависимостей перед публичным запуском; подписка на обновления безопасности `pdfjs-dist`.
