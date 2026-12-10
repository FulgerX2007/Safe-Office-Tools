# syntax=docker/dockerfile:1

# ---- build: the same `npm ci && npm run build` as CI ----
# Runs on the builder's own platform: the output is static files, the same for
# every target, so a multi-arch image needs no emulated Node build.
FROM --platform=$BUILDPLATFORM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS build
# git: the build stamps `git describe` into the app (see vite-plugins/build-info.ts).
RUN apk add --no-cache git
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN git config --global --add safe.directory /app && npm run build

# ---- server: the Go binary with dist/ embedded (server/embed.go) ----
# Cross-compiled on the builder's platform as well: no QEMU for arm64.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:cf2fc05a29c7c40e7e14c6528ed5ca016d2b82daa1104c8004d9679589c7ed4d AS server
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY server/ ./
RUN rm -rf site
COPY --from=build /app/dist ./site
# Reproducible: no paths, no VCS stamp, no build id. Standard library only,
# so nothing is downloaded.
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o /out/safe-office-tools .

# ---- runtime: one static binary, nothing else ----
# No shell, no libc, no package manager. The server writes nothing to disk, so
# the container runs on a read-only root without any tmpfs.
FROM scratch
COPY --from=server /out/safe-office-tools /safe-office-tools
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD ["/safe-office-tools", "healthcheck"]
ENTRYPOINT ["/safe-office-tools"]
CMD ["serve"]
