---
name: software-factory
description: Multi-provider Software Factory skills from Google (DeepMind / AI Studio Build / Antigravity / SRE DORA & DiRT / Gemini Cost-Gated Multimodal), Anthropic (Claude Code / MCP 2025-03-26), OpenAI (Codex Eval Flywheel / Structured Contracts), Vercel & 21st.dev (Hairline 1px Architectural UI Craft), Cursor & Windsurf (Invariant Guard), and Microsoft & Playwright (Hermetic Browser Swarm). Use for all engineering, UI/UX design, TDD verification, security redaction, and multi-agent swarm audit purposes.
---

# Multi-Provider Software Factory Skill Pack

This skill equips any AI coding agent or engineering swarm with the **12 Software Factory skills** from **Google, Anthropic, OpenAI, Vercel & 21st.dev, Cursor & Windsurf, Microsoft & Playwright, and Cloud-Native SaaS** integrated into `src/engine/softwareFactorySkills.ts`.

---

## 1. Provider Skill Catalog & When to Invoke

| Skill ID | Provider | Origin Framework | Primary Purpose |
| :--- | :--- | :--- | :--- |
| `google-antigravity-factory` | **Google** | Google DeepMind / AI Studio / Antigravity | Fan-out multi-agent swarm orchestration & deterministic acceptance gates |
| `google-sre-dora-release-gate` | **Google** | Google SRE Workbook / DORA Release Engineering | 3-dimensional release gate (`Functional`, `Set-Cookie`, `Visual`) & `hostMap` normalization |
| `google-gemini-cost-gated-multimodal` | **Google** | Gemini 2.5 Flash / Multimodal Visual Judge | `0.1%` pixel-diff cost gate (`$0.00` short-circuit) + 10-parameter semantic rubric |
| `google-unslop-cobalt-design` | **Google** | Google Frontend Design Constitution + Hallmark Cobalt | Order of Resolution, `1px` hairline grids, human editorial numbering (`01.`), `tabular-nums` |
| `anthropic-claude-code-swe-loop` | **Anthropic** | Claude Code / SWE-bench Engineering Loop | Deep modules, single source of truth (`src/config/template.config.ts`), surgical TDD |
| `anthropic-mcp-jsonrpc-governance` | **Anthropic** | Model Context Protocol (`MCP 2025-03-26`) | 100% UI-to-MCP parity across 13 tools, 7 URI resources, 5 prompts, and scoped Bearer RBAC |
| `openai-codex-eval-flywheel` | **OpenAI** | OpenAI Codex / Eval-Driven Flywheel | Boundary unit tests (`node:test`) for every functional, cookie, visual, and SLA rule |
| `openai-structured-verdict-contracts` | **OpenAI** | OpenAI Structured Outputs & OpenAPI 3.1 | Strict schema compliance & zero-secret `curl --resolve` redaction (`Authorization`, `Cookie`, `x-api-key`) |
| `vercel-21st-hairline-ui-craft` | **Vercel & 21st.dev** | Vercel Web Guidelines + `@lucasmarkes/hairline` | Authentic isometric vector figures (`HairlineTerrain`, `HairlineExploded`) & ARIA tablists |
| `cursor-windsurf-invariant-guard` | **Cursor & Windsurf** | Cursor `AGENTS.md` / Windsurf Cascade | Enforces the 4 immutable repository invariants across multi-file edits |
| `playwright-hermetic-browser-swarm` | **Microsoft & Playwright** | Playwright CLI / Headless Chromium Swarm | Real headless browser verification across all 5 Managed SaaS views with 0 console errors |
| `managed-saas-multitenant-finops` | **Cloud-Native SaaS** | Multi-Tenant SaaS Control Plane & FinOps | Per-org tenant isolation (`X-ReleaseGate-Org-Id`), subscription quotas, and capacity ledger |

---

## 2. How to Use These Skills for All Purposes

### Purpose A: UI/UX Craft & Anti-Slop Design Audits (`ui-ux-craft`)
- Invoke `google-unslop-cobalt-design` + `vercel-21st-hairline-ui-craft`.
- Enforce human editorial numbering (`01. Monitored Properties`, never `01 // Monitored Properties`), `1px solid` hairline borders, `font-mono tabular-nums` on all numeric metrics, and zero artificial neon glows or `blur-3xl` blobs.
- Run:
  ```bash
  npx tsx --test src/engine/designSystemAudit.test.ts
  ```

### Purpose B: Pure Domain Logic & TDD (`tdd-pure-logic`)
- Invoke `anthropic-claude-code-swe-loop` + `openai-codex-eval-flywheel`.
- Keep all domain logic pure in `src/engine/*.ts` with zero DOM dependencies and pair every module with a `*.test.ts` file.
- Run:
  ```bash
  npm test && npm run lint
  ```

### Purpose C: SRE 3-Dimensional Release Gate & FinOps Cost-Gating (`sre-release-gate`)
- Invoke `google-sre-dora-release-gate` + `google-gemini-cost-gated-multimodal`.
- Always short-circuit VLM inspection when `pixelDiffPct <= 0.1%` (`0.001`) so identical captures cost `$0.00`.

### Purpose D: Security & Zero-Secret Reproduction (`security-zero-secret`)
- Invoke `openai-structured-verdict-contracts` + `anthropic-mcp-jsonrpc-governance`.
- Redact `Authorization`, `Cookie`, `Set-Cookie`, and `x-api-key` from all generated `curl --resolve` commands and store only SHA-256 token digests.

### Purpose E: Hermetic Browser Swarm Verification (`browser-e2e-swarm`)
- Invoke `playwright-hermetic-browser-swarm` + `google-antigravity-factory`.
- Run:
  ```bash
  npm run ruflo:audit
  ```
- Review the single-file improvement blueprint in `/SWARM_IMPROVEMENT_PLAN.md` or query `GET /api/v1/software-factory/audit`.
