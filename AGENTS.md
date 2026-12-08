# AGENTS.md — Universal Multi-Agent Instructions (100% Pure Native Rust + GKE Kubernetes)

## Architectural Boundaries & Module Map

| Module | File Path | Responsibility |
| :--- | :--- | :--- |
| **Rust Crate Manifest** | `Cargo.toml` | Zero-external-dependency pure Rust (`edition = "2021"`, `rustc 1.100.1`) release crate with LTO & symbol stripping. |
| **Control Plane & K8s Supervisor** | `rust-runtime/src/main.rs` | Native Rust HTTP/1.1 control plane (`:3000`), OpenMetrics server (`:9464`), K8s CLI (`--k8s-apply`), Swarm Audit CLI (`--ruflo-audit`), and static SPA asset server (`static-ui/`). |
| **3-Dim Gate Engine** | `rust-runtime/src/rules.rs` | Pure Rust functions for Functional Headers, Set-Cookie parity, Visual Diff `0.1%` cost-gating, `hostMap` Location normalization, and zero-secret `curl --resolve` generation. |
| **Multi-Tenant SaaS Engine** | `rust-runtime/src/tenants.rs` | Multi-tenant workspace URN builder, Super Admin Go Mode (605+ orgs), unassigned org provisioning, and `O(N)` user search/pagination. |
| **MCP 2025-03-26 Server** | `rust-runtime/src/mcp.rs` | Native Rust JSON-RPC 2.0 Model Context Protocol server exposing 20 release gate, IaC, observability, and Kubernetes tools. |
| **Prometheus OpenMetrics** | `rust-runtime/src/prometheus.rs` | Pure Rust OpenMetrics 1.0.0 exporter (`:3000/metrics` and `:9464/metrics`) and PromQL instant query evaluator. |
| **GKE Kubernetes Reconciler** | `rust-runtime/src/k8s.rs` | Declarative Kubernetes manifest parser and pod supervisor for `infra/k8s/gke-rust-release-gate.yaml`. |
| **GKE Kubernetes Manifest** | `infra/k8s/gke-rust-release-gate.yaml` | Production GKE Autopilot/Standard stack (`Namespace`, `ConfigMap`, `PersistentVolumeClaim`, `Deployment`, `Service`, `HorizontalPodAutoscaler`). |
| **AWS Terraform Stack** | `infra/terraform/*.tf` | 100% Config-as-Code provisioning for S3, SSM, DynamoDB, Synthetics Canaries, and Bedrock Nova Lite IAM. |
| **Swarm Audit Plan** | `SWARM_IMPROVEMENT_PLAN.md` | Multi-agent audit matrix (`IMP-01` through `IMP-08`) and continuous verification playbook. |

## Core Invariants Never to Break
1. **100% Pure Native Rust**: Never introduce `.ts`, `.tsx`, `.mjs`, or Node.js runtime dependencies into the codebase.
2. **Zero-Secret Reproduction**: Never expose secrets (`Authorization`, `Cookie`, `x-api-key`) in generated `curl --resolve` commands or webhook payloads.
3. **Cost-Gated AI Visual Judge**: Always keep Amazon Bedrock Nova Lite (`amazon.nova-lite-v1:0`) behind the `0.1%` pixel-diff cost gate so identical screenshots cost `$0.00`.
4. **TDD & Zero-TS Verification**: Always run `cargo test` (`make test`) and the zero-TypeScript lint gate (`make lint`) after modifying any file.
