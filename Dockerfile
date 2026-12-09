# syntax=docker/dockerfile:1

# ---- build: the same `npm ci && npm run build` as CI ----
# Runs on the builder's own platform: the output is static files, the same for
# every target, so a multi-arch image needs no emulated Node build.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
# git: the build stamps `git describe` into the app (see vite-plugins/build-info.ts).
RUN apk add --no-cache git
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN git config --global --add safe.directory /app \
 && npm run build \
 && node scripts/nginx-conf.mjs /app/nginx.conf

# ---- runtime: static files only, served by an unprivileged nginx ----
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY --from=build /app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
