# ============================================================================
# SYNTHETIC RELEASE GATE — 100% PURE NATIVE RUST GOOGLE RUNTIME & GKE IMAGE
# ============================================================================
# Zero Node.js, Zero TypeScript.
# Compatible with:
#   - Google Kubernetes Engine (GKE Autopilot & Standard, /data PVC, :9464 OpenMetrics)
#   - Google Cloud Run Gen2 (gVisor sandbox, port 3000)
#   - Docker & Docker Compose
# ============================================================================

# ----------------------------------------------------------------------------
# STAGE 1: Compile Pure Native Rust Binary (`synthetic-release-gate-rust`)
# ----------------------------------------------------------------------------
FROM rust:1.83-bookworm AS rust-builder
WORKDIR /build-rust

COPY Cargo.toml ./
COPY rust-runtime ./rust-runtime
COPY infra ./infra

RUN cargo test --release --no-fail-fast && \
    cargo build --release --bin synthetic-release-gate-rust

# ----------------------------------------------------------------------------
# STAGE 2: Production Google Cloud Run / GKE Kubernetes Container
# ----------------------------------------------------------------------------
FROM debian:bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd -r releasegate && useradd -r -g releasegate -d /app -s /sbin/nologin releasegate

COPY --from=rust-builder /build-rust/target/release/synthetic-release-gate-rust /usr/local/bin/synthetic-release-gate-rust
COPY static-ui /app/static-ui
COPY static-ui /app/dist
COPY infra /app/infra
COPY SWARM_IMPROVEMENT_PLAN.md spec.md ARCHITECTURE.md /app/

RUN mkdir -p /data/screenshots /data/runs /data/tenants /app/.data && \
    chown -R releasegate:releasegate /app /data

ENV PORT=3000
ENV METRICS_EXPORTER_PORT=9464
ENV DATA_DIR=/data
ENV DEPLOYMENT_TOPOLOGY=google-gke-native-rust
ENV RUNTIME_ENGINE=native-rust-std
ENV STORAGE_BACKEND=k8s-pvc-atomic-fs
ENV VISUAL_JUDGE_BACKEND=cost-gated-vlm-0.1pct

VOLUME ["/data"]
EXPOSE 3000 9464

USER releasegate

HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/v1/health || exit 1

ENTRYPOINT ["/usr/local/bin/synthetic-release-gate-rust"]
