# ============================================================================
# SYNTHETIC RELEASE GATE — ALL-IN-ONE VENDOR-AGNOSTIC KUBERNETES DOCKERFILE
# ============================================================================
# Self-sufficient single container image packaging:
#   1. React + Vite SPA (`dist/`)
#   2. Express OpenAPI 3.1 + MCP JSON-RPC 2.0 Control Plane (`server.ts` on :3000)
#   3. Embedded Headless Playwright Chromium Synthetic Runner (HTTP/DNS/TLS +
#      1280x760 HD DOM screenshots — zero external cloud synthetics required)
#   4. Built-in Prometheus TSDB Collector & OpenMetrics Exporter (`:3000/metrics`
#      and standalone `:9464/metrics`)
#   5. PersistentVolumeClaim (`/data`) atomic JSON & screenshot storage
# ============================================================================

FROM node:22-bookworm-slim AS base
WORKDIR /app

# Install Chromium runtime & DNS/TLS diagnostic dependencies for self-contained execution
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    dnsutils \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    openssl \
    wget \
  && rm -rf /var/lib/apt/lists/*

# Install dependencies and bundled Playwright Chromium browser
RUN corepack enable && corepack prepare pnpm@10.6.5 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile && \
    npx playwright install chromium

# Copy source code, pre-create /data mount point, and build frontend SPA
COPY . .
RUN mkdir -p /data/screenshots /data/runs /data/tenants && \
    pnpm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV METRICS_EXPORTER_PORT=9464
ENV DATA_DIR=/data
ENV DEPLOYMENT_TOPOLOGY=k8s-all-in-one-self-contained
ENV RUNNER_BACKEND=k8s-embedded-playwright
ENV STORAGE_BACKEND=k8s-pvc-atomic-fs
ENV VISUAL_JUDGE_BACKEND=k8s-self-hosted-vlm

VOLUME ["/data"]
EXPOSE 3000 9464

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["pnpm", "exec", "tsx", "server.ts"]
