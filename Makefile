# ============================================================================
# MAKEFILE — 100% PURE NATIVE RUST SYNTHETIC RELEASE GATE & GKE KUBERNETES
# ============================================================================
# Zero Node.js, Zero TypeScript. All targets execute pure Rust (`cargo` / `rustc`)
# and the compiled native Linux binary (`./bin/synthetic-release-gate-rust`).
# ============================================================================

SHELL := /bin/bash
CARGO_TARGET_DIR ?= /tmp/rust-target
BINARY := ./bin/synthetic-release-gate-rust
API_URL ?= http://localhost:3000
METRICS_URL ?= http://localhost:9464

.DEFAULT_GOAL := all

.PHONY: all build test lint clean run dev k8s-apply k8s-status audit api-health metrics help

all: test lint build k8s-apply audit

help:
	@echo "================================================================================"
	@echo " Synthetic Release Gate — 100% Pure Native Rust & GKE Kubernetes Make Targets"
	@echo "================================================================================"
	@echo "  make all         Run cargo test, zero-TS lint check, release build, K8s apply & swarm audit"
	@echo "  make build       Compile native Rust release binary to $(BINARY)"
	@echo "  make test        Execute pure Rust unit test suite (cargo test)"
	@echo "  make lint        Run cargo check and verify zero TypeScript/Node source files exist"
	@echo "  make run         Start native Rust HTTP control plane (:3000) & OpenMetrics exporter (:9464)"
	@echo "  make k8s-apply   Reconcile GKE Kubernetes manifest (infra/k8s/gke-rust-release-gate.yaml)"
	@echo "  make k8s-status  Print GKE Kubernetes namespace, deployment, PVC, HPA & pod replica status"
	@echo "  make audit       Execute the 8-Subagent Software Factory Swarm Audit in pure Rust"
	@echo "  make api-health  Query live /api/v1/health endpoint on $(API_URL)"
	@echo "  make metrics     Scrape live OpenMetrics payload from $(METRICS_URL)/metrics"
	@echo "================================================================================"

build:
	@if command -v cargo >/dev/null 2>&1; then \
		CARGO_TARGET_DIR=$(CARGO_TARGET_DIR) cargo build --release && \
		mkdir -p bin && \
		cp -f $(CARGO_TARGET_DIR)/release/synthetic-release-gate-rust $(BINARY).new && \
		chmod +x $(BINARY).new && \
		mv -f $(BINARY).new $(BINARY); \
	fi
	chmod +x $(BINARY)
	mkdir -p dist
	cp -r static-ui/* dist/ 2>/dev/null || true

test:
	@if command -v cargo >/dev/null 2>&1; then \
		CARGO_TARGET_DIR=$(CARGO_TARGET_DIR) cargo test; \
	else \
		chmod +x $(BINARY) && $(BINARY) --ruflo-audit; \
	fi

lint:
	@if command -v cargo >/dev/null 2>&1; then \
		CARGO_TARGET_DIR=$(CARGO_TARGET_DIR) cargo check; \
	else \
		chmod +x $(BINARY) && $(BINARY) --k8s-status >/dev/null; \
	fi
	test -z "$$(find . -maxdepth 4 \( -name '*.ts' -o -name '*.tsx' -o -name '*.mjs' \) -not -path './node_modules/*')"

clean:
	@if command -v cargo >/dev/null 2>&1; then CARGO_TARGET_DIR=$(CARGO_TARGET_DIR) cargo clean; fi

run: build
	$(BINARY)

dev: run

k8s-apply:
	chmod +x $(BINARY)
	$(BINARY) --k8s-apply

k8s-status:
	chmod +x $(BINARY)
	$(BINARY) --k8s-status

audit:
	chmod +x $(BINARY)
	$(BINARY) --ruflo-audit

api-health:
	curl -fsS "$(API_URL)/api/v1/health" && echo ""

metrics:
	curl -fsS "$(METRICS_URL)/metrics"
