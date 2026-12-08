//! 100% Pure Native Rust Library for Synthetic Release Gate, Kubernetes Runtime Supervisor,
//! MCP 2025-03-26 JSON-RPC 2.0 Server, and Built-In Prometheus OpenMetrics TSDB.
//!
//! Zero TypeScript, zero external runtime dependencies — pure Rust (`edition = "2021"`).

pub mod k8s;
pub mod mcp;
pub mod prometheus;
pub mod rules;
pub mod tenants;
