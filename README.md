# Safe Office Tools

Конвертация файлов прямо в браузере. Сервера, принимающего файлы, нет — документ не покидает ваше устройство.

Первый инструмент: **PDF → JPG** — все или выбранные страницы, пресеты и ручные DPI/качество, ZIP или файлы по одной, PDF с паролем.

## Модель безопасности

Что мы обещаем и на чём это держится:

| Обещание | Механизм |
|---|---|
| Файл никуда не отправляется | HTTP-заголовок `Content-Security-Policy` с `connect-src 'self'`, `default-src 'self'`, `form-action 'none'`: браузер сам запрещает странице **и её воркерам** соединяться с чужими адресами. У сайта нет API, принимающего файлы. |
| Ничего не сохраняется | Файлы, пароли и результаты живут только в памяти вкладки. `localStorage` / `sessionStorage` / `indexedDB` не используются (правило ESLint). «Стереть сейчас» освобождает память и canvas. |
| Работает без интернета | Service worker предзагружает всё приложение, включая ресурсы pdf.js. Кэшируются только наши файлы, никаких runtime-кэшей. |
| Запущен тот самый код | Воспроизводимая сборка + `SHA256SUMS`; SRI (`integrity`) на скриптах и стилях. |

Честные оговорки:

- **CSP должен приходить заголовком.** `<meta>`-копия в `index.html` — лишь дополнительная защита: она не действует на воркеры и не поддерживает `frame-ancestors`. Хостинг обязан отдавать заголовки из `dist/_headers` (Cloudflare Pages и Netlify читают этот файл; для другого сервера возьмите значения из `security/csp.ts`).
- `'wasm-unsafe-eval'` в `script-src` нужен декодерам pdf.js (JPEG 2000, ICC). Он разрешает компиляцию WebAssembly, но не `eval` JavaScript.
- Счётчик «Запросы на другие хосты» внизу страницы — подсказка, а не гарантия: заблокированные CSP запросы и запросы воркеров в него не попадают.
- Воркер pdf.js загружается через `new Worker()`, где SRI не поддерживается; его целостность подтверждает `SHA256SUMS`.

Подробнее для пользователей — страница `#/security` («Как это проверить?»).

## Как проверить самому

1. DevTools → Network: во время конвертации только GET-запросы к своему origin (код, шрифты, cMaps). Ни одного POST, ни одного чужого хоста.
2. Откройте сайт один раз, отключите сеть, обновите страницу — конвертация работает.
3. Сверьте сборку с релизом:

```bash
git checkout <тег релиза>
npm ci && npm run build
diff dist/SHA256SUMS <SHA256SUMS из релиза>   # главная проверка
(cd dist && sha256sum -c SHA256SUMS)          # файлы совпадают со списком
```

Сборка воспроизводима: без source maps и дат, версия и коммит берутся из `package.json` и `git describe`. CI на каждый коммит делает вторую чистую сборку в другом каталоге и сравнивает `SHA256SUMS`.

## Свой сервер (Docker)

```bash
docker compose up -d --build     # http://localhost:8080 (порт: PORT=9000 docker compose up -d)
```

Образ собирает проект так же, как CI (`npm ci && npm run build`), и отдаёт `dist/` через непривилегированный nginx.
Конфиг nginx генерируется из `security/csp.ts` (`scripts/nginx-conf.mjs`), поэтому заголовки те же, что в `_headers`.
Контейнер только раздаёт статику: файлы пользователей на него не отправляются.
Он запускается с read-only файловой системой, без capabilities и с `no-new-privileges`.

Проверить, что образ содержит ровно ту сборку, что и исходники:

```bash
npm ci && npm run build
docker run --rm --entrypoint cat safe-office-tools:local /usr/share/nginx/html/SHA256SUMS | diff - dist/SHA256SUMS
```

CI делает эту проверку и смотрит заголовки работающего контейнера.

## Разработка

Требуется Node.js 22 (см. `.nvmrc`).

```bash
npm ci
npm run dev        # dev-сервер (без CSP и service worker)
npm run check      # tsc + eslint + unit-тесты (Vitest)
npm run coverage   # unit-тесты с порогом покрытия 80% для src/core и src/tools
npm run e2e        # Playwright (Chromium) против production-сборки под теми же заголовками
npm run build      # dist/ + dist/_headers + dist/SHA256SUMS
```

Фикстуры PDF для e2e лежат в `e2e/fixtures/` и пересоздаются `node scripts/make-fixtures.mjs` (см. `e2e/fixtures/README.md`).

## Как добавить инструмент

1. Создайте `src/tools/<id>/index.ts`, экспортирующий `Tool`:

   ```ts
   export const jpgToPdf: Tool = {
     id: 'jpg-to-pdf',               // маршрут #/jpg-to-pdf
     title: 'JPG → PDF',
     description: 'Собрать картинки в один PDF.',
     accepts: ['image/jpeg', 'image/png'],
     status: 'ready',
     mount: (el) => mountJpgToPdf(el), // рисует UI в el, возвращает функцию очистки
   };
   ```

2. Зарегистрируйте его в `src/tools/catalog.ts` (одна строка). Шапка, главная и роутер подхватят его сами.
3. Ресурсы (object URL, canvas, документы) регистрируйте в `createScope()` из `src/core/resources.ts` и освобождайте в функции очистки — тогда «Стереть сейчас» их уничтожит.
4. Скачивание — только через `src/core/download.ts`.
5. Никаких сетевых вызовов с данными пользователя и никаких новых источников в CSP. e2e-фикстура `network-guard` уронит тест на любой запрос к чужому origin, не-GET-запрос или нарушение CSP.

## Лицензия

MIT — см. `LICENSE`.
