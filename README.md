# Safe Office Tools

Конвертация файлов прямо в браузере. Сервера нет — документ не покидает ваше устройство.

Первый инструмент: **PDF → JPG**.

## Разработка

```bash
npm ci
npm run dev      # dev-сервер
npm run check    # tsc + eslint + unit-тесты
npm run e2e      # Playwright против production-сборки
npm run build    # сборка в dist/
```

Требуется Node.js 22 (см. `.nvmrc`).

План реализации: `docs/plans/20261208-client-side-portal-pdf-to-jpg.md`.
