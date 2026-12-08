# Safe Office Tools

Конвертация файлов прямо в браузере. Сервера нет — документ не покидает ваше устройство.

Первый инструмент: **PDF → JPG**.

## Разработка

```bash
npm ci
npm run dev      # dev-сервер
npm run check    # tsc + eslint + unit-тесты
npm run e2e      # Playwright против production-сборки
npm run build    # сборка в dist/ + dist/SHA256SUMS
```

Требуется Node.js 22 (см. `.nvmrc`).

## Проверка сборки

Сборка воспроизводима: из одного коммита получаются одинаковые байты
(без source maps, без дат; версия и коммит берутся из `git describe`).

```bash
git checkout <тег релиза>
npm ci && npm run build
diff dist/SHA256SUMS <SHA256SUMS из релиза>   # главная проверка
(cd dist && sha256sum -c SHA256SUMS)          # файлы совпадают со списком
```

CI на каждый коммит делает вторую чистую сборку в другом каталоге и сравнивает `SHA256SUMS`.

Дополнительно `index.html` подключает скрипт и стили с `integrity="sha384-…"` (SRI).
Воркер pdf.js загружается через `new Worker()`, где SRI не поддерживается:
его целостность подтверждает `SHA256SUMS`.

План реализации: `docs/plans/20261208-client-side-portal-pdf-to-jpg.md`.
