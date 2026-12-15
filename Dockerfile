ARG BUN_VERSION=1.4.2
FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY . .
ARG TARGETARCH
RUN case "${TARGETARCH}" in \
      amd64) TARGET="bun-linux-x64-baseline-musl" ;; \
      arm64) TARGET="bun-linux-arm64-musl" ;; \
      *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
    esac && \
    bun scripts/compile.ts --target "${TARGET}" --outfile /out/chronigram

FROM alpine:3.21
RUN apk add --no-cache libstdc++
COPY --from=build /out/chronigram /chronigram
ENV CHRONIGRAM_DATA_DIR=/data PORT=3000
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3000}/health" || exit 1
ENTRYPOINT ["/chronigram"]

