# Замена nginx в Docker-образе на свой Go-сервер

## Overview
- **Что делаем**: в образе `ghcr.io/fulgerx2007/safe-office-tools` вместо `nginx-unprivileged` работает один статический Go-бинарник. Сайт (`dist/`) вшит в него через `go:embed`, образ собирается `FROM scratch`.
- **Зачем**: nginx здесь делает только три вещи:
  - отдаёт статические файлы;
  - ставит заголовки безопасности (CSP, COOP и др.);
  - отключает кеш для `sw.js`.

  Ради этого в образе лежит целый веб-сервер с busybox, shell и своим конфигом. Нужен ещё генератор конфига (`scripts/nginx-conf.mjs`), а с read-only rootfs nginx требует writable `/tmp` (из-за этого ломался деплой в Portainer/Swarm).
- **Что получаем**:
  - в образе один файл без shell, libc и пакетов. Поверхность атаки и объём аудита минимальные;
  - корневая ФС read-only **без tmpfs**: серверу некуда и незачем писать;
  - сервер берёт заголовки из `dist/_headers`. Это тот же файл, что для Cloudflare Pages/Netlify, и он покрыт `SHA256SUMS`. Отдельного nginx-конфига больше нет;
  - при старте бинарник сверяет вшитые файлы с вшитым `SHA256SUMS` и не запускается при расхождении;
  - образ весит примерно 8 МБ вместо ~50 МБ.
- **Что не меняется**: продуктовое обещание. Сервер только отдаёт статику, файлы пользователей на него не отправляются. Не меняются и CSP, деплой на Cloudflare/Netlify через `_headers`, e2e против `vite preview`.

## Context (from discovery)
- Текущая схема:
  - `Dockerfile`: Node-стадия (`npm ci && npm run build && node scripts/nginx-conf.mjs`), затем `nginxinc/nginx-unprivileged:1.29-alpine`;
  - `HEALTHCHECK` через `wget`.
- `security/csp.ts` — единственный источник заголовков. Из него генерируются:
  - `headersFile()` → `dist/_headers` (`/*` — 5 заголовков безопасности, `/sw.js` — `Cache-Control: no-cache`);
  - `nginxConf()` → конфиг nginx. Он повторяет те же заголовки, плюс `types { text/javascript mjs; application/manifest+json webmanifest; }` и `location = /_headers { return 404; }`;
  - `preview.headers` для e2e.
- Сейчас nginx **не сжимает** ответы (в базовом конфиге образа `gzip` выключен) и не ставит `Cache-Control` нигде, кроме `sw.js`. Кешированием управляют только ETag и Last-Modified.
- Состав `dist/` (5.7 МБ, ~210 файлов):
  - `index.html`, `sw.js`, `workbox-<hash>.js`, `manifest.webmanifest`, `icons/*.png|svg`;
  - `assets/main-<hash>.js|css` и `assets/pdf.worker.min-<hash>.mjs`;
  - `pdfjs/`: `cmaps/*.bcmap` (168), `standard_fonts/*.pfb|ttf`, `wasm/*.wasm`, `iccs/*.icc`, файлы `LICENSE*` без расширения;
  - `_headers`, `SHA256SUMS`.
- Где nginx и его пути упоминаются:
  - `Dockerfile`, `scripts/nginx-conf.mjs`, `security/csp.ts` (`nginxConf`), `security/csp.test.ts`;
  - `.github/workflows/ci.yml` (job `docker`: `--entrypoint cat /usr/share/nginx/html/SHA256SUMS`), `.github/workflows/image.yml` (комментарий);
  - `compose.yaml`, `deploy/synology/compose.yaml` (`tmpfs: /tmp`);
  - `README.md`, `CLAUDE.md`, `docs/deploy/synology.md`, гайд по Portainer.
- **Параллельная работа**: в другом треде готовится PR с исправлением tmpfs для Portainer/Swarm (`/tmp` через `volumes`, `type: tmpfs`, гайд `deploy/portainer/`). Его стоит влить **до** этого плана: он чинит уже опубликованные nginx-образы. Этот план затем убирает tmpfs из всех compose-файлов и правит раздел «Ошибки» в гайде.
- Go: актуальная версия **1.27** (1.27.4). В песочнице стоит 1.24, поэтому сборка и тесты идут в CI/Docker с образом `golang:1.27-alpine`, закреплённым по digest.
- Внешних Go-зависимостей **нет**, только стандартная библиотека. Brotli в stdlib нет, поэтому сжатие только gzip.

## Development Approach
- **testing approach**: Regular (сначала код, затем тесты в той же задаче)
- complete each task fully before moving to the next
- make small, focused changes
- **CRITICAL: every task MUST include new/updated tests** for code changes in that task
- **CRITICAL: all tests must pass before starting next task** - no exceptions
- **CRITICAL: update this plan file when scope changes during implementation**
- Go-код: `gofmt`, `go vet`, без внешних модулей, сервер получает `fs.FS` параметром (тестируется на `fstest.MapFS`, без `go:embed`).

## Testing Strategy
- **Go unit tests** (`server/*_test.go`, `go test ./...`), table-driven:
  - заголовки на каждом типе ответа: 200, 206, 304, 404, 405 и `/`;
  - MIME для каждого расширения;
  - Range, gzip-согласование, ETag/304;
  - path traversal, каталоги, `_headers` → 404;
  - разбор `_headers`, проверка `SHA256SUMS`.
- **Тест на настоящей сборке**: `TestRealDist` читает каталог из `SITE_DIR`, а без переменной пропускается. В CI он идёт после `npm run build`. Проверяет, что у каждого файла в `dist/` есть явный MIME-тип, что `SHA256SUMS` сходится и что заголовки совпадают с `_headers`.
- **TS**: `security/csp.test.ts` теряет тесты `nginxConf` и получает тест на новое правило кеширования в `_headers`.
- **Контейнер** (CI job `docker`): существующие `curl`-проверки заголовков переносятся на новый образ и дополняются: gzip, `immutable` на `/assets/*`, 404 с CSP, 405 на POST, healthcheck, запуск с `--read-only` **без** tmpfs.
- **e2e**: основной набор по-прежнему против `vite preview` (ему нужен `dist-e2e` с тестовым стендом, которого нет в образе). Добавляется один Chromium-спек против контейнера (`E2E_CONTAINER_URL`): страница открывается под CSP из заголовка, service worker ставится, после `setOffline(true)` и перезагрузки сайт работает. Он ловит ошибки кеширования, которые unit-тесты не видят.

## Progress Tracking
- mark completed items with `[x]` immediately when done
- add newly discovered tasks with ➕ prefix
- document issues/blockers with ⚠️ prefix

## Solution Overview

```
Docker build
  stage node  (BUILDPLATFORM): npm ci && npm run build  →  dist/ (+ _headers, SHA256SUMS)
  stage go    (BUILDPLATFORM): COPY dist → server/site/; GOOS/GOARCH=$TARGETOS/$TARGETARCH
                               CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w -buildid="
  stage final: FROM scratch; COPY /safe-office-tools; USER 65532:65532; EXPOSE 8080
```

Кросс-компиляция Go заменяет эмуляцию: arm64-образ собирается на amd64-раннере без QEMU, как и сейчас.

**Бинарник `safe-office-tools`**:
- `serve` (по умолчанию), флаг `-addr :8080`;
- `healthcheck`: GET `http://127.0.0.1:8080/`, код выхода 0/1. Вызывается из `HEALTHCHECK`, потому что в scratch нет `wget`;
- `sums`: печатает вшитый `SHA256SUMS` в stdout. Заменяет `docker run --entrypoint cat …`, ведь в scratch нет `cat`.

**Старт сервера** (всё в памяти, до открытия порта):
1. Обойти `fs.FS`, прочитать каждый файл.
2. Сверить SHA-256 каждого файла с `SHA256SUMS`. Если файла нет в списке, он лишний или хэш другой, сервер завершается с ошибкой. Так гарантируется: что отдаётся, то и опубликовано.
3. Разобрать `_headers` строгим парсером. Неизвестный синтаксис — ошибка запуска, а не тихий пропуск.
4. Для каждого файла подготовить: MIME из явной таблицы (неизвестное расширение — ошибка запуска), ETag из SHA-256 и gzip-вариант (`gzip.BestCompression`), если он меньше хотя бы на 10% и тип сжимаемый (js, mjs, css, html, json, webmanifest, svg, bcmap, pfb, ttf, icc). PNG и wasm не сжимаются: wasm от pdf.js уже плотный, выигрыш проверить при реализации.

**Обработка запроса**:
- только `GET` и `HEAD`, остальное — 405 с `Allow: GET, HEAD`;
- путь: `path.Clean`, `/` → `index.html`, каталог → его `index.html` или 404. Списков каталогов нет, `..` и `\` не проходят. `/_headers` → 404 (как сейчас в nginx);
- заголовки из `_headers` ставятся на **каждый** ответ, включая 404/405/304 (аналог `add_header … always`);
- `Content-Type` из таблицы, `ETag`, `Vary: Accept-Encoding` для файлов с gzip-вариантом;
- gzip отдаётся, если клиент его принимает и запроса `Range` нет. С `Range` отдаётся identity через `http.ServeContent`: Range, If-Range, If-None-Match, 206/416 из stdlib;
- без `Last-Modified`: у embed-файлов нет даты, ETag надёжнее;
- `http.Server` с `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout`, `IdleTimeout`, `MaxHeaderBytes`; без заголовка `Server`; graceful shutdown по SIGTERM (`docker stop`).

**Кеширование**: правила живут в `security/csp.ts` → `_headers`, а не в Go. Тогда Cloudflare/Netlify получают те же правила.

| Путь | Cache-Control | Почему |
|---|---|---|
| `/assets/*` | `public, max-age=31536000, immutable` | имена с хэшем от Vite |
| `/sw.js` | `no-cache` | как сейчас, иначе пользователи застревают на старой версии |
| остальное | не задаётся (браузер ревалидирует по ETag) | `index.html`, `manifest`, `pdfjs/*` без хэша в имени |

## Technical Details
- **Почему `_headers`, а не JSON-экспорт из `csp.ts`**: файл уже генерируется, уже лежит в `dist/`, уже покрыт `SHA256SUMS` и уже является контрактом для Cloudflare/Netlify. Go-сервер становится третьим потребителем одного артефакта, нового генератора нет. Поддерживается ровно подмножество, которое генерирует `headersFile()`: точный путь, префикс `/dir/*`, `/*`. Заголовки всех подходящих правил объединяются, как у Netlify. Вывод `headersFile()` проверяется Go-парсером в CI (`TestRealDist`), так что расхождение форматов ловится сразу.
- **Таблица MIME** (явная, без `mime.TypeByExtension`, потому что в scratch нет `/etc/mime.types`, а при `nosniff` ошибка типа ломает загрузку):
  - `.html` `text/html; charset=utf-8`, `.js`/`.mjs` `text/javascript; charset=utf-8`, `.css` `text/css; charset=utf-8`;
  - `.webmanifest` `application/manifest+json`, `.json` `application/json`, `.svg` `image/svg+xml`, `.png` `image/png`;
  - `.wasm` `application/wasm` (нужен для `instantiateStreaming`), `.ttf` `font/ttf`;
  - `.bcmap`, `.pfb`, `.icc` `application/octet-stream`;
  - `SHA256SUMS`, `LICENSE*` (без расширения) `text/plain; charset=utf-8`.
- **Раскладка**:
  - `server/go.mod` (module `github.com/fulgerx2007/safe-office-tools/server`, `go 1.27`);
  - `server/main.go`: флаги, подкоманды, сигналы;
  - `server/site.go`: загрузка `fs.FS`, сверка `SHA256SUMS`, подготовка файлов;
  - `server/headers.go`: парсер `_headers`;
  - `server/handler.go`: `http.Handler`;
  - `server/mime.go`;
  - `server/embed.go`: `//go:embed all:site`, `server/site/` в `.gitignore`. Только этот файл знает про embed.
  
  `go:embed` не видит файлы выше модуля, поэтому `dist/` копируется в `server/site/` в Dockerfile, а локально через `npm run server` (`build` + копия + `go run ./server`).
- **Воспроизводимость**: `-trimpath -buildvcs=false -ldflags "-s -w -buildid="`, `CGO_ENABLED=0`, Go закреплён по digest. Два билда одного коммита дают один и тот же бинарник (проверка в CI). Побайтовая воспроизводимость самого образа (`SOURCE_DATE_EPOCH`, `rewrite-timestamp`) в этот план не входит.
- **Логи**: по умолчанию только старт/стоп и ошибки, **без access log**. Сервер не видит пользовательских данных, но IP-адреса и время посещений — тоже данные, которые незачем копить. Access log включается флагом `-access-log` для отладки. *Решение архитектора, см. «Открытые вопросы».*
- **Пользователь**: `USER 65532:65532` числом (в scratch нет `/etc/passwd`). Порт 8080 > 1024, capabilities не нужны, `cap_drop: ALL` остаётся.

## What Goes Where
- **Implementation Steps** (`[ ]`): Go-сервер, Dockerfile, `csp.ts`, CI, compose-файлы, документация.
- **Post-Completion**: ручная проверка на Synology и в Portainer, выпуск релиза.

## Implementation Steps

### Task 1: Правило кеширования в `_headers` и удаление `nginxConf`

**Files:**
- Modify: `security/csp.ts`, `security/csp.test.ts`
- Delete: `scripts/nginx-conf.mjs`

- [ ] `headersFile()` добавляет блок `/assets/*` → `Cache-Control: public, max-age=31536000, immutable`
- [ ] удалить `nginxConf()` и `scripts/nginx-conf.mjs` (Dockerfile перестаёт его вызывать в Task 5; до тех пор задачи идут в одной ветке)
- [ ] тесты: `_headers` содержит правила `/*`, `/sw.js`, `/assets/*`; тесты `nginxConf` удалены
- [ ] `npm run check` — must pass before task 2

### Task 2: Go-модуль: загрузка сайта, сверка `SHA256SUMS`, MIME

**Files:**
- Create: `server/go.mod`, `server/site.go`, `server/site_test.go`, `server/mime.go`, `server/mime_test.go`

- [ ] `loadSite(fsys fs.FS) (*site, error)`: все файлы в память, SHA-256, сверка с `SHA256SUMS` в обе стороны (нет в списке / нет файла / другой хэш)
- [ ] явная таблица MIME; неизвестное расширение — ошибка
- [ ] gzip-варианты для сжимаемых типов (только если меньше на ≥10%), ETag = `"` + первые 32 hex SHA-256 + `"`, для gzip `-gz` в конце
- [ ] тесты (`fstest.MapFS`): корректный сайт; лишний файл; отсутствующий файл; неверный хэш; неизвестное расширение; маленький файл не сжимается; `TestRealDist` по `SITE_DIR`
- [ ] `go vet ./... && go test ./...` — must pass before task 3

### Task 3: Парсер `_headers`

**Files:**
- Create: `server/headers.go`, `server/headers_test.go`

- [ ] строгий разбор: строка пути с `/` в колонке 0, затем строки `  Name: value`, пустые строки между блоками
- [ ] сопоставление: точный путь, `/prefix/*`, `/*`; заголовки подходящих правил объединяются в порядке файла
- [ ] тесты: вывод нынешнего `headersFile()` (фикстура + `TestRealDist`); неизвестный синтаксис → ошибка; `/sw.js` получает и общие заголовки, и `no-cache`; `/assets/x.js` получает `immutable`, `/index.html` — нет
- [ ] `go test ./...` — must pass before task 4

### Task 4: HTTP-обработчик и бинарник

**Files:**
- Create: `server/handler.go`, `server/handler_test.go`, `server/main.go`, `server/main_test.go`, `server/embed.go`
- Modify: `.gitignore` (`server/site/`), `package.json` (скрипт `server`)

- [ ] обработчик по «Обработке запроса» выше
- [ ] `main`: подкоманды `serve` / `healthcheck` / `sums`, флаги `-addr`, `-access-log`; таймауты; graceful shutdown
- [ ] тесты (`httptest`):
  - заголовки безопасности на 200, 206, 304, 404, 405;
  - `/` = `index.html`; каталог без index → 404; `/_headers` → 404; `/../etc/passwd`, `%2e%2e`, `\` → 404;
  - gzip при `Accept-Encoding: gzip`, identity без него и при `Range`; `Vary`;
  - `If-None-Match` → 304; `Range: bytes=0-9` → 206; неверный Range → 416;
  - `HEAD` без тела; `POST` → 405 + `Allow`;
  - `healthcheck` против тестового сервера: 0 при 200, 1 при недоступности
- [ ] `go test ./...` — must pass before task 5

### Task 5: Dockerfile на scratch и compose без tmpfs

**Files:**
- Modify: `Dockerfile`, `.dockerignore`, `compose.yaml`, `deploy/synology/compose.yaml`, `deploy/portainer/compose.yaml` (после PR про tmpfs)

- [ ] стадии `node` → `go` (кросс-компиляция по `TARGETOS/TARGETARCH`) → `scratch`; `HEALTHCHECK ["/safe-office-tools","healthcheck"]`; `ENTRYPOINT ["/safe-office-tools"]`; `USER 65532:65532`
- [ ] `golang:1.27-alpine` и `node:22-alpine` закреплены по digest
- [ ] из всех compose-файлов убрать `tmpfs`; `read_only: true`, `cap_drop: ALL`, `no-new-privileges` остаются
- [ ] локально: `docker build`, `docker run --read-only --cap-drop ALL` без tmpfs стартует и становится healthy; размер образа записать в план
- [ ] run tests — must pass before task 6

### Task 6: CI

**Files:**
- Modify: `.github/workflows/ci.yml`, `.github/workflows/image.yml`
- Create: `e2e/container.spec.ts`

- [ ] job `go`: `setup-go` (1.27), `gofmt -l` пусто, `go vet`, `go test ./...` с `SITE_DIR=dist` после `npm run build`
- [ ] воспроизводимость бинарника: две сборки одного коммита → одинаковый SHA-256
- [ ] job `docker`:
  - `docker run --rm img sums | diff -u dist/SHA256SUMS -` (вместо `--entrypoint cat`);
  - контейнер с `--read-only --cap-drop ALL` без tmpfs;
  - текущие проверки CSP, `no-cache` для `sw.js`, `text/javascript` для `.mjs`;
  - новые: `immutable` на `/assets/*`, `Content-Encoding: gzip`, CSP на 404, 405 на POST, `application/wasm`, статус `healthy` из `docker inspect`
- [ ] `e2e/container.spec.ts` (Chromium, пропускается без `E2E_CONTAINER_URL`): CSP пришёл заголовком, SW установлен, офлайн-перезагрузка работает; network guard
- [ ] `image.yml`: обновить комментарий (Go + scratch); сборка мультиарха без QEMU сохраняется
- [ ] CI зелёный — must pass before task 7

### Task 7: Verify acceptance criteria
- [ ] заголовки контейнера совпадают с `_headers` на всех путях (сравнение в CI, а не на глаз)
- [ ] образ стартует на read-only rootfs без tmpfs, в `docker stack deploy` тоже
- [ ] подмена файла в `server/site/` перед сборкой без обновления `SHA256SUMS` → бинарник не стартует
- [ ] Firefox и Safari вручную: сайт, PDF → JPG, офлайн после установки PWA
- [ ] `npm run check`, `npm run e2e`, `go test ./...`

### Task 8: [Final] Update documentation
- [ ] README: раздел «Свой сервер (Docker)» — Go-сервер, scratch, без tmpfs; проверка хэшей через `docker run --rm IMAGE sums`
- [ ] `docs/deploy/synology.md` и гайд Portainer: схема (nginx → Go-сервер), команда сверки, «Безопасность контейнера», убрать раздел про ошибку `/tmp/proxy_temp` (оставить заметку для старых образов)
- [ ] CLAUDE.md: команды (`go test`, `npm run server`), раскладка `server/`, `security/csp.ts` питает `_headers` → Go-сервер; правило «таблица MIME явная, новый тип файла в `dist/` = строка в `mime.go`»
- [ ] переместить план в `docs/plans/completed/`

## Открытые вопросы (решает архитектор)
1. **Access log**: выключен по умолчанию (предложение) или включён, как у nginx?
2. **`scratch` или `gcr.io/distroless/static:nonroot`**: предлагаю scratch. В distroless есть `/etc/passwd`, CA и tzdata, но серверу они не нужны, а это лишний внешний базовый образ.
3. **Бинарники в GitHub Releases** (linux/amd64, arm64, darwin, windows) для запуска без Docker: одна команда, сайт внутри. Это не входит в план, можно сделать отдельно.

## Post-Completion
*Items requiring manual intervention or external systems - no checkboxes, informational only*

- Synology: обновить проект в Container Manager, убедиться, что статус `healthy`, а DSM-прокси отдаёт те же заголовки (проверить в DevTools на `index.html`, `pdf.worker*.mjs`, `sw.js`).
- Portainer/Swarm: обновить стек без tmpfs.
- Выпустить релиз (тег на `main`), в заметках упомянуть смену сервера и новую команду сверки хэшей.
