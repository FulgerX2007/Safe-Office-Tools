# Установка через Portainer

Сайт запускается как стек (stack) Portainer на любом Docker-хосте: сервер, VPS, NAS или Raspberry Pi (образ есть для Intel/AMD и ARM).
Контейнер только раздаёт статические файлы: документы пользователей на него не попадают — вся обработка идёт в браузере.

```
Браузер ──HTTPS 443──▶ обратный прокси (Nginx Proxy Manager, Traefik, Caddy…)
                          └──HTTP──▶ 127.0.0.1:18080 ──▶ контейнер safe-office-tools (nginx, только чтение)
```

Для Synology без Portainer есть отдельная инструкция: [synology.md](synology.md).

## Что нужно

- Portainer CE 2.19 или новее, подключённое окружение Docker standalone (не Swarm).
- Обратный прокси с сертификатом для HTTPS, например `tools.example.com`.
  Без HTTPS сайт тоже откроется, но браузер не включит офлайн-режим (service worker работает только по HTTPS или на `localhost`).

Образ: `ghcr.io/fulgerx2007/safe-office-tools`. Его собирает GitHub Actions:

| Тег | Когда обновляется |
|---|---|
| `latest` | после каждого изменения `main` |
| `0.1.0` (номер релиза) | при публикации релиза `v0.1.0`, дальше не меняется |
| `sha-<коммит>` | у каждой сборки, не меняется |

## 1. Создать стек

**Stacks** → **Add stack** → имя `safe-office-tools`. Дальше один из двух способов.

### Вариант А: Web editor

Build method: **Web editor** — вставьте содержимое [`deploy/portainer/compose.yaml`](../../deploy/portainer/compose.yaml).

Просто и без доступа к GitHub из Portainer, но обновлять стек вы будете вручную.

### Вариант Б: Repository (рекомендуется)

Build method: **Repository**:

- Repository URL: `https://github.com/FulgerX2007/Safe-Office-Tools`;
- Repository reference: `refs/heads/main`;
- Compose path: `deploy/portainer/compose.yaml`;
- Authentication: выключено (репозиторий публичный).

Portainer берёт compose-файл прямо из репозитория, поэтому изменения настроек контейнера (например, новые параметры безопасности) приходят сами.
Как включить автообновление — в разделе [Обновление](#обновление).

### Переменные окружения

В блоке **Environment variables** можно задать (все необязательные):

| Переменная | По умолчанию | Зачем |
|---|---|---|
| `IMAGE_TAG` | `latest` | закрепить версию: `0.1.0` или `sha-<коммит>` |
| `BIND` | `127.0.0.1` | адрес хоста, на котором слушает контейнер |
| `PORT` | `18080` | порт на хосте |

Нажмите **Deploy the stack**. Через полминуты в **Containers** у `safe-office-tools` должен быть статус `healthy`.

> Если загрузка образа завершается ошибкой `denied`, пакет в GitHub Container Registry ещё приватный.
> Один раз: GitHub → ваш профиль → **Packages** → `safe-office-tools` → **Package settings** → **Change visibility** → **Public**.

Тома (volumes) не нужны: у сайта нет данных, которые надо сохранять.

## 2. Подключить обратный прокси

Порт выбирается по тому, где работает прокси.

- **Прокси на том же хосте, вне Docker** (nginx, Caddy, DSM): оставьте `BIND=127.0.0.1`. Цель прокси — `http://127.0.0.1:18080`.
  Из локальной сети контейнер напрямую недоступен, только через HTTPS.
- **Прокси на другой машине**: задайте `BIND=0.0.0.0` (или IP нужного интерфейса) и закройте порт `18080` файрволом для всех, кроме прокси.
- **Прокси в Docker на том же хосте** (Nginx Proxy Manager, Traefik): удобнее подключить контейнер к сети прокси и не публиковать порт.
  В Web editor добавьте в сервис `web` сеть прокси и уберите `ports`, например для сети `proxy`:

  ```yaml
      networks: [proxy]
  networks:
    proxy:
      external: true
  ```

  Цель прокси — `http://safe-office-tools:8080`. Этот вариант доступен только в Web editor: compose-файл из репозитория не знает о ваших сетях.

В любом прокси не добавляйте и не заменяйте заголовки `Content-Security-Policy` и другие заголовки безопасности: их отдаёт сам контейнер, прокси должен передавать их без изменений.
HSTS на прокси включать можно.

## 3. Проверка

```bash
curl -sI https://tools.example.com/ | grep -iE 'content-security-policy|x-content-type-options|cross-origin-opener-policy|referrer-policy'
```

Должны прийти все четыре заголовка, а в `Content-Security-Policy` — `connect-src 'self'`. Если их нет, прокси отвечает в обход контейнера или их перезаписывает.

В браузере:

- внизу страницы через несколько секунд должно быть «Офлайн-режим: готов» (только по HTTPS);
- «Запросы на другие хосты: 0» после конвертации любого файла;
- страница «Как это проверить?» объясняет, как убедиться в этом через DevTools.

## Обновление

**Вручную (оба варианта).** **Stacks** → `safe-office-tools` → **Editor** (или **Pull and redeploy** для варианта Б) → включите **Re-pull image and redeploy** → **Update the stack**.
Без этого переключателя Portainer перезапустит контейнер со старым образом `latest`, который уже лежит на хосте.

**Автоматически (вариант Б).** **Stacks** → `safe-office-tools` → **GitOps updates**: включите, Mechanism **Polling**, интервал например `5m`, и включите **Re-pull image** и **Force redeployment**.
Без **Force redeployment** Portainer передеплоит стек только при изменении compose-файла в репозитории, а новый образ `latest` не подхватит.

После обновления проверьте внизу сайта, что «Версия» показывает новый коммит.

Если обновляться нужно только осознанно, задайте `IMAGE_TAG` с номером релиза (`0.1.0`) или `sha-<коммит>` и меняйте его сами.

## Тот ли это код?

Сборка воспроизводима, поэтому содержимое образа можно сверить с исходниками:

```bash
# на Docker-хосте
docker run --rm --entrypoint cat ghcr.io/fulgerx2007/safe-office-tools:latest /usr/share/nginx/html/SHA256SUMS > image.sums

# на любом компьютере, из того же коммита (он показан внизу сайта: «Версия: 0.1.0 · <коммит>»)
git checkout <коммит> && npm ci && npm run build
diff dist/SHA256SUMS image.sums   # пусто = байт в байт тот же сайт
```

## Безопасность контейнера

- Файловая система только для чтения, все Linux capabilities сброшены, `no-new-privileges`.
- nginx работает от непривилегированного пользователя.
- По умолчанию контейнер слушает только `127.0.0.1` — снаружи до него можно дойти только через HTTPS-прокси.
