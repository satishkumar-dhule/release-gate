# SPEC.md — Universal Edge & Cloud Release Gate Specification

> **Living Specification**: Keep this document synchronized whenever domain models, UI screens, routing rules, or MCP tools change.

---

## 1. Core Mental Model: Properties, Self-Contained Environments & Any-2-Env Diffing

### 1.1 No Separate "Mode" or "Stage" Concept
Earlier iterations separated **Environment** (`prod`, `uat1`), **Tier/Network** (`Staging` vs `Prod`), and **Comparison Mode / Topology** (`Akamai Edge`, `AWS Header`, `Different URL`, `Prod vs Prod`). That triple layer created redundant UI controls and conceptual friction.

In the unified model:
1. **A Property (Site)** (e.g., `www`, `help`, `trailhead`, `appexchange`, `developer`, `events`, etc.) owns:
   - A list of **Checks** (`CheckItem`: HTTP/Playwright synthetic checks with assertions and multi-step flows).
   - A list of **Self-Contained Environments** (`PropertyEnvironmentTarget` / `EnvironmentConfig`).
2. **An Environment is Self-Contained**:
   - Every environment already encapsulates **how traffic reaches it**:
     - `baseUrl`: Target URL or canonical host mapping (e.g., `https://www.salesforce.com` or `https://www-uat1.salesforce.com`).
     - `edgeHost`: Optional Edge DNS / `--resolve` override (e.g., `www.salesforce.com.edgekey.net`, `www.salesforce.com.edgesuite-staging.net`, or `d2sfdc-prod.cloudfront.net`).
     - `customHeaders`: Optional request headers injected into synthetic probes (e.g., `aws-cf-cd-staging: true; x-canary-stage: candidate` or `Pragma: akamai-x-cache-on, akamai-x-get-cache-key`).
   - Because each environment decides its own routing mechanism internally, **"Mode" is not a separate selector** and **"Stage" is not a separate sub-concept**.
   - **Strict 1:1 Environment Parity (`3. Configure` ↔ `2. Compare`)**:
     - `getPropertyEnvironmentTargets()` derives the selectable environment list strictly 1:1 from `app.envs` (the exact environments configured in `3. Configure → 2. Environments`).
     - If a property has 2 environments configured in `3. Configure → 2. Environments` (`PROD` and `UAT`), `2. Compare` displays those exact 2 environments (`Manage Envs (2) →`).
     - When an environment is added (via the 1-Click Environment Templates or custom form), edited, or deleted in `3. Configure → 2. Environments`, the `Env A` and `Env B` selectors in `2. Compare` immediately reflect the exact same list and count.
3. **Any-2-Environment Diff Gate (`Env A` vs `Env B`)**:
   - Comparing environments is simply choosing **`Env A`** (Candidate) and **`Env B`** (Baseline) from the property's environment list and clicking **Run Diff** (or `⇄` to swap `Env A` and `Env B`).
   - This uniformly supports `Prod vs Stage`, `Prod vs Prod (AWS vs Akamai)`, `UAT vs Prod`, `Green vs Blue`, or any custom pair without mode switches.

---

## 2. Five-Screen Application Architecture

The left-rail navigation (`TopBar.tsx`) is a sleek **icon-only navigation rail** (`md:w-14` on desktop, single-row `h-11` on mobile) exposing 5 primary workspaces as uniform square icon tiles (`h-7.5 w-7.5 md:h-9 md:w-9 rounded-lg`) with permanently visible corner step numerals (`1`–`5`, `data-testid="nav-step-1"`..`nav-step-5`), zero text clutter below the icons, screen-reader labels (`sr-only`), and studio-glass hover tooltips. Primary operational stages (`1`–`4`) anchor the top rail, workspace/utility tools (`Run Check`, `History`, `Quick Jump`, `Theme`, `Usage & Limits`, `Workspace & Team`) occupy the middle/utility cluster as matching square icon tiles, and **`5. About`** is pinned in the **extreme last section** of the navigation rail (bottom-most tile on desktop, rightmost tile on mobile) separated by a hairline divider.

| # | Screen | Nav Location | Primary Component | Responsibility |
| :- | :--- | :--- | :--- | :--- |
| **1** | **1. Sites** | Top Rail #1 | `SyntheticsOrchestratorView.tsx` | Fleet matrix of all properties (14 default Salesforce properties + user properties), GO/NO-GO release posture, check matrix, AWS CloudWatch Synthetics canary inventory, global Edge PoP selector, 2-step inline property deletion (`Delete?` / `Cancel`), and **Restore 14 Default Sites** recovery. |
| **2** | **2. Compare** | Top Rail #2 | `WorkbenchToolbar.tsx` + `CheckListPane.tsx` + `EvidenceInspectorPane.tsx` | Switch between **Compare 2 Envs** and **Single Run** view, select **Env A** and **Env B** or any **Global Edge PoP** directly in the top bar, swap (`⇄`), and inspect per-check evidence across **Headers**, **Cookies**, **Visual** (Side-by-Side, Wipe Slider, Diff Box, or Single Run full capture), and **Flow**. |
| **3** | **3. Configure** | Top Rail #3 | `ConfigHubView.tsx` + `SetupView.tsx` + `PoliciesView.tsx` | Unified `.sc-toolbar` + `.sc-subtoolbar` workspace (no redundant 3rd inner header strip) managing `1. Checks`, `2. Environments` (edge-to-edge architectural sheet with `.sc-table-head` columns, single-line `1-Click Templates` + `Sync AWS` bar, and inline single-line add form), `3. Ignored Changes` (Header/Cookie/Visual baselines), plugin registry, and AWS IaC blueprints. All `Compare` entry points across `3. Configure` use the unified `GitCompareArrows` + `Compare` + `ArrowRight` (`sc-btn-accent`) control. |
| **4** | **4. Automate** | Top Rail #4 | `McpStudioView.tsx` + `DevStudioView.tsx` | Interactive MCP JSON-RPC 2.0 & REST API Explorer with 100% UI-to-MCP parity across 20 tools, 11 resources, 6 prompts, and scoped Bearer token governance. |
| **5** | **5. About** | **Extreme Last Section** | `AboutSlidesView.tsx` + `aboutSlidesModel.ts` | Interactive 6-slide presentation deck & storyboard explaining internal workings (Edge PoP routing, `hostMap` normalization, 3-Dim Gate Engine, `0.1%` cost-gated Bedrock Nova Lite Visual AI), 3 simple 60-second user journeys, and 1-click live feature launchers. |

### 2.1 Unified Atelier Studio Control System (`src/index.css`)
All screens (`1. Sites`, `2. Compare`, `3. Configure`, `4. Automate`, `5. About`) and all full-bleed modal/sheet workspaces (`Usage & Limits` / Capacity pane in `SaaSUsageConsumptionView.tsx`, `Workspace & Team` in `SaaSAccountOrgModal.tsx`, `Run History`, `Catchpoint Test Builder`, `Quick Jump`, `Landing Gate`) follow one cohesive page architecture:
1. **Top Toolbar + Subtoolbar + Single-Line Action Bar Rhythm**: Every workspace opens with Row 1 `.sc-toolbar` (`min-h-12`, crisp `font-display` title, inline metric/context telemetry, `.sc-btn` actions), Row 2 `.sc-subtoolbar py-0` (`h-10` tabs with `.sc-badge` counts), and a single-line filter/action strip (`border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2`).
2. **Edge-to-Edge Hairline Sheets & `.sc-table-head` Tables**: All lists, environment inventories, capacity/usage ledgers, quota strips, and workspace governance views use edge-to-edge hairline-divided sheets (`divide-y` / `divide-x divide-[var(--sc-hairline)]`) and sticky `.sc-table-head` tables instead of floating padded card grids.
3. **Zero-Pill Discipline & Unified Compare Controls**: Buttons, badges, and segmented controls use `rounded-lg` / `rounded-md` studio geometry (`.sc-btn`, `.sc-btn-sm`, `.sc-segmented`, `.sc-segmented-btn`, `.sc-badge`). Every `Compare` navigation button across `1. Sites`, `3. Configure` (`1. Checks`, `2. Environments`, `3. Ignored Changes`), and header toolbars uses `GitCompareArrows` + `Compare` + `ArrowRight` (`sc-btn-accent`).
4. **Uniform Step Numerals & Tabular Numerals**: Step headings and navigation tiles consistently use `1`–`5` / `1.`–`5.` and `tabular-nums` on every counter, latency, and credit figure.

### 2.2 Astryx × Hallmark (`Cobalt`) × `@lucasmarkes/hairline` × 21st.dev × Unslop Craft Constitution
1. **Hallmark `Cobalt` Technical Drafting Theme (`index.html`, `src/index.css`, `src/components/ui/CobaltAsciiField.tsx`)**:
   - **Typography Trio**: `Familjen Grotesk` (`-0.028em` tracking, tabular figures) for architectural display headings (`--font-display`), `IBM Plex Sans` for dense operational body (`--font-sans`), and `JetBrains Mono` (`--font-mono`) for receipts, hashes, Edge IPs, and `curl --resolve` blocks.
   - **Paper & Ink Ramp**: Light mode uses warm technical drafting paper (`#F2F4F8` base, `#FAFBFD` card, `#E7EBF2` sunken, `#1858E8` cobalt accent, `#0B6B58` teal secondary); Dark mode uses Unslop/Astryx graphite (`#0A0A0A` base, `#121212` card, `#1A1A1A` elevated, `#4F8BFF` cobalt accent, `#2DD4BF` teal secondary).
   - **Live 30fps `8×16` ASCII Traffic Field `<canvas>` (`CobaltAsciiField.tsx`)**: Renders a generated ASCII packet field (`· : + * # @` + telemetry fragments) behind the Landing Gate with a pointer-reactive lens, `IntersectionObserver` pause, and `prefers-reduced-motion` single-still fallback.
   - **Physical 2px-Edge Keycaps & Diagonal Cut-Corner Panels**: `.sc-btn`, `.sc-btn-primary`, `.sc-btn-secondary`, and `.sc-kbd` render with a `2px` physical bottom edge (`box-shadow: 0 2px 0 ...`) that depresses by `1px` on `:active`; callout frames use `.sc-cut-panel` (`clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%)`).
2. **Genuine `@lucasmarkes/hairline` Interactive Isometric Library (`src/components/ui/HairlineFigures.tsx`)**:
   - Imports real pointer-reactive 5:4 isometric figures directly from `@lucasmarkes/hairline/react` (`Router`, `Exploded`, `Sieve`, `Relay`, `Terminal`, `Terrain`, `Vault`, `Patch`, `Branches`, `Cabinet`, `Dish`, `Hub`, `Stack`, `Rebuild`, `Slow`, `Phosphor`) styled via the 6 official `--hairline-*` CSS custom properties (`--hairline-plate`, `--hairline-hi`, `--hairline-edge`, `--hairline-mid`, `--hairline-lo`, `--hairline-ink`) and live `onRead` telemetry captions across the Landing Gate and `5. About`.
3. **Astryx Full-Bleed Page Architecture & Unslop Anti-Slop Cleanliness**:
   - All views (`1. Sites`, `2. Compare`, `3. Configure`, `4. Automate`, `5. About`, and the docked `Capacity & Workspace` pane at `md:left-14`) share the exact full-bleed 2-row architectural header (`.sc-toolbar` + `.sc-subtoolbar` with bottom-underlined tabs) and edge-to-edge 1px ruled ledger grids without floating `rounded-2xl` card-in-card cages or candy pill badges.
   - Enforced permanently by automated unit tests in `src/engine/designSystemAudit.ts` & `src/engine/designSystemAudit.test.ts`.

---

## 3. Three-Dimensional Release Gate & Visual AI Judge

Implemented in `/src/engine/rules.ts` and rendered in `/src/components/EvidenceInspectorPane.tsx`:

1. **Functional HTTP Headers & Redirect Parity**:
   - Evaluates status code match (`200/200`, `301/301`) and critical CDN/security headers (`cache-control`, `content-security-policy`, `strict-transport-security`, `x-Cache-Key`, `x-amz-cf-pop`).
   - Normalizes environment-specific hostnames via `hostMap` when comparing `Location` redirect headers across different-URL environments.
   - Supports per-header **Accept Diff** (`✓ Accept` / `Accepted`) to baseline expected infrastructural variances.
2. **Set-Cookie Parity**:
   - Compares cookie presence, `Secure`, `HttpOnly`, `SameSite`, domain, and TTL parity between `Env A` and `Env B`.
   - Supports per-cookie **Accept Diff**.
3. **Visual UI Diff & Cost-Gated Bedrock Nova Lite Judge**:
   - **0.1% Cost Gate**: Pixel diffs below `0.1%` short-circuit at `$0` AI cost.
   - **Clean Visual Canvas**:
     - No redundant pill bar above the screenshots and no AI validation table below the screenshots.
     - Diff bounding boxes are highlighted directly on the `Env A` and `Env B` screenshots.
     - Hovering any diff bounding box reveals a floating caption popover with the AI/structural observation (`Env A` vs `Env B`) and an inline **Accept Region** button.
4. **Zero-Secret Reproducibility (`cURL`)**:
   - Generates `curl --resolve` commands for both `Env A` and `Env B` with all sensitive headers (`Authorization`, `Cookie`, `x-api-key`) stripped.

---

## 4. Cascading Property Lifecycle & Full MCP Parity

- **Cascading Property Deletion (`deletePropertyRecord` in `server.ts`)**:
  - Deleting a property via UI (`1. Sites` or `3. Configure`) or MCP (`delete_property`) atomically purges the property from runtime config, deletes all associated synthetic run records (`staging` and `prod` / `Env A` and `Env B`), clears active-run pointers, removes per-property check overrides, and persists `.runtime-catchpoint-config.json`.
- **1-Click Fleet Recovery (`POST /api/v1/properties/restore-defaults`)**:
  - Restores all 14 default Salesforce properties and re-seeds synthetic baseline runs at any time.

---

## 5. Real-Time Execution Streaming & Location Visibility

Every test or canary run must explicitly show **where** the execution is happening and stream progress in real time:
1. **Canary Run (`Run` / `Run Now` in `1. Sites`)**:
   - Auto-opens/focuses the **Canary Inspector Drawer** on the `Checks` tab and renders the **Live Canary Execution Monitor** (`data-testid="canary-live-run-monitor"`) plus a top-level **Live Execution & Location Strip** (`data-testid="sites-live-execution-strip"`).
   - Displays **Where**: Canary Name (`ak-www-prod-stg`), Target (`www.prod.staging`), Edge IP & PoP (`23.48.201.18 (IAD-89)`), Canonical Host (`https://www.salesforce.com`), and Run Key.
   - Streams check-by-check progress in real time (`Queued` → `1/3 HTTP Probe…` → `2/3 DOM Capture…` → `✓ Ran HH:MM:SS`) with an active check row highlight and progress bar.
   - Retains the completion card after finishing with 1-click navigation to **`Open Run in 2. Compare →`** and **`View in History`**.
2. **Compare Run (`Run Diff` / `Re-run` in `2. Compare`)**:
   - Displays a persistent live execution banner (`data-testid="compare-live-run-banner"`) showing **Where** (`Env A ↔ Env B` and paired AWS Synthetics canaries), live check progress, per-check streaming badges in `CheckListPane.tsx`, and post-run completion state.

---

## 6. Full Single Run View (`Single Run` vs `Compare 2 Envs`)

1. **Direct Navigation to Single Run View from `1. Sites` (`SyntheticsOrchestratorView.tsx`)**:
   - Clicking `Single Run` on any AWS Canary row, `View Single Run` in the Canary Inspector Drawer toolbar, `View Single Run →` in the Live Execution Monitor or History tab, or clicking any check row inside the Canary Inspector Drawer opens the workbench directly in **Single Run View** (`compareMode = 'single'`) bound to that exact `targetId` and `runKey`.
2. **First-Class Mode Switcher & Single Run Controls (`WorkbenchToolbar.tsx`)**:
   - Row 1 exposes a primary **`Compare 2 Envs` | `Single Run`** mode toggle (`data-testid="workbench-mode-toggle"`).
   - In `Single Run` mode, Row 1 displays a `SINGLE RUN · X/Y PASS` badge, active run label, a single **Env** selector (`data-testid="select-single-env"`), a **Run** snapshot selector (`data-testid="select-single-run-key"`), and a **`Run Single Env`** button (`data-testid="btn-run-single-env"`).
   - Row 2 renders `data-testid="single-run-topology-strip"` with environment URL, Edge DNS/Headers, active Run ID, AWS Synthetics Canary name, and a **`Compare vs Another Env →`** button.
3. **Single Run Queue & Evidence Inspector (`CheckListPane.tsx` & `EvidenceInspectorPane.tsx`)**:
   - `CheckListPane.tsx` displays per-check `PASS`/`FAIL` badges and captured header counts (`N hdr`) in Single Run mode.
   - `EvidenceInspectorPane.tsx` displays all captured headers (`All Captured (N)`), all captured cookies (`All Captured (N)`), and a dedicated full-width **Single Run DOM Capture** view (`data-testid="single-run-visual-view"`) with single-run HTTP/latency/assertion telemetry cards and full-width 1280×760 screenshot.

---

## 7. Global Edge PoP Selection & Execution (`GLOBAL_EXECUTION_POPS`)

Users can trigger runs from any specific global Edge Point of Presence (PoP) across all workspaces:
1. **9 Global Execution PoPs (`src/config/template.config.ts`)**:
   - `iad` (`IAD-89 · Ashburn, VA · us-east-1`), `sfo` (`SJC-51 · San Jose, CA · us-west-1`), `nrt` (`NRT-19 · Tokyo, JP · ap-northeast-1`), `sin` (`SIN-11 · Singapore, SG · ap-southeast-1`), `syd` (`SYD-06 · Sydney, AU · ap-southeast-2`), `fra` (`FRA-56 · Frankfurt, DE · eu-central-1`), `lhr` (`LHR-62 · London, UK · eu-west-2`), `ams` (`AMS-54 · Amsterdam, NL · eu-west-1`), and `gru` (`GRU-04 · São Paulo, BR · sa-east-1`), plus `auto` (Property Default PoP).
2. **First-Class PoP Selectors Everywhere Runs Are Triggered**:
   - **`1. Sites` Top Toolbar (`SyntheticsOrchestratorView.tsx`)**: Exposes `data-testid="sites-select-execution-pop"` right next to `Run All Sites`.
   - **Canary Inspector Drawer Action Bar (`SyntheticsOrchestratorView.tsx`)**: Exposes `data-testid="canary-drawer-select-pop"` right next to `Run Now`.
   - **`2. Compare` & `Single Run` Toolbar (`WorkbenchToolbar.tsx`)**: Exposes `data-testid="toolbar-select-execution-pop"` in Row 1 right next to `Run Diff` and `Run Single Env`, and displays the active PoP badge (`data-testid="topology-active-pop"`) in Row 2 and in `compare-live-run-banner`.
3. **End-to-End PoP Routing & Header Stamping (`server.ts` & `httpFlowProber.ts`)**:
   - `POST /api/v1/synthetics/canaries/:canaryName/start` and `POST /api/v1/synthetics/fan-out` accept `popId` and pass it into `executeLiveSalesforceRun({ ..., popId })`.
   - Each executed check and `RunRecord` stamps `executionPop` (`popId`, `popCode`, `city`, `country`, `awsRegion`, `stagingEdgeIp`, `prodEdgeIp`) and injects PoP-accurate edge response headers (`x-sfdc-edge-pop`, `x-akamai-edgescape`, `content-language`, `x-cache`, `x-cache-remote`).

---

## 8. Core Invariants & Verification Commands

1. **Single-Source-of-Truth Config**: Never hardcode hostnames or edge IPs inside React components; resolve through `src/config/template.config.ts` and `src/engine/targetRoutingModel.ts`.
2. **Zero-Secret Reproduction**: Never expose secrets in generated `curl` commands or webhook payloads.
3. **Cost-Gated Visual AI Judge**: Always keep Bedrock Nova Lite (`amazon.nova-lite-v1:0`) behind the `0.1%` pixel-diff gate.
4. **Verification Suite**:
   - Unit tests: `npm test` (`npx --yes tsx --test src/engine/*.test.ts`)
   - Type & Lint check: `compile_applet` + `lint_applet`

---

## 9. Absolute Workspace Namespace Isolation & Built-In Prometheus Collector

1. **Absolute Workspace Namespaces (`src/engine/orgNamespaceEngine.ts` & `src/engine/saasTenantEngine.ts`)**:
   - Every workspace tenant owns an isolated canonical namespace URN `urn:release-gate:workspace:<slug>:<orgId>` with zero shared properties, runs, baselines, quotas, or credentials across boundaries.
2. **Built-In Prometheus TSDB Collector & PromQL v1 API (`src/engine/builtinPrometheusEngine.ts` & `src/engine/metricsExporterEngine.ts`)**:
   - Exposes OpenMetrics/Prometheus endpoints (`/metrics`, `/metrics/:workspaceId`), a standalone metrics exporter (`scripts/metrics-exporter.ts` on `:9464`), and built-in Prometheus HTTP API v1 routes (`/prometheus/api/v1/query`, `query_range`, `series`, `labels`, `targets`, `status/tsdb`) for direct Grafana datasource attachment.
   - **Zero UI Visualization Boundary**: Prometheus/Grafana timeseries charts are **never** rendered inside the app UI — Grafana is the sole timeseries visualization layer, while the app UI exposes canonical namespace URN & `/metrics/:workspaceId` text references in `Workspace & Team`.

---

## 10. Fully Managed Multi-Tenant SaaS Architecture

1. **Zero Customer Infrastructure Setup**:
   - The platform runs as a **100% fully managed SaaS** control plane and global edge synthetic fleet (`Managed Edge Runners` + `Managed SaaS Runner`) with zero customer Kubernetes manifests (`K8s YAML`) or self-managed infrastructure downloads.
2. **Streamlined Authentication Landing & Home Workspace**:
   - The public landing gate (`SaaSLoginGateView`) exposes strictly **`1. Overview`** (live Edge PoP selector + account provisioning) and **`2. Plans`** — without About/walkthrough links or static example fixtures.
   - `1. Sites` exposes workspace operational monitoring cleanly without duplicate About links.
3. **Production-Only Live Probes & Consumption Ledger**:
   - Capacity and consumption tracking reflect genuine live runs, checks, and AI visual evaluations (with zero simulation buttons or HTTP status overrides).

---

## 11. Dedicated Super-Admin Control Plane (`/super-admin`) & Multi-Tenant Allocation Invariants

1. **Dedicated Super-Admin URL & Secret-Backed Auth Gate (`src/engine/superAdminEngine.ts` & `src/components/SuperAdminControlPlaneView.tsx`)**:
   - Accessible exclusively at `/super-admin` (and `/admin`), completely invisible to customer-facing `/` sessions.
   - Authenticates against `process.env.SAAS_ADMIN_USERNAME` and `process.env.SAAS_ADMIN_PASSWORD` via `crypto.scryptSync` + `crypto.timingSafeEqual` (or first-run scrypt claim persisted to `.data/super-admin-claim.json` when environment secrets contain only template placeholders), issuing an in-memory HMAC-SHA256 Bearer token.
2. **Strict Separation of User-Created vs. Super-Admin-Created Organizations (`src/engine/saasTenantEngine.ts`)**:
   - **User Self-Service Org Creation (`POST /api/v1/saas/orgs`)**: When a signed-in SaaS user creates an organization, that user becomes `OWNER` of the new organization.
   - **Super-Admin Org Creation (`POST /api/v1/superadmin/orgs`)**: Defaults to `ownerUserId: 'unassigned'` (`ownerId: 'unassigned'`, `memberships[orgId]: {}`). **Zero existing users** automatically inherit or see an unallocated Super-Admin organization, and no user's `defaultOrgId` is overwritten unless Super-Admin explicitly allocates them.
   - **Zero Silent Fallback Impersonation**: Tenant mutations (`createOrganization`, `inviteOrAddMember`, `updateMemberRole`, `removeMember`, `updateOrgProperties`, `createOrgApiKey`, `revokeOrgApiKey`) never fall back to `usr-01-principal` when an actor is unknown. New Google OAuth users and orphaned users receive isolated personal workspaces instead of being auto-added to `org-global-edge`.
3. **Super-Admin Organization Allocation, Deallocation, Ownership Transfer & Deep Cloning (`server.ts` & `src/engine/orgNamespaceEngine.ts`)**:
   - **Allocate User (`POST /api/v1/superadmin/orgs/:orgId/allocate`)**: Assigns any existing user (or auto-provisions by email) to an organization as `OWNER`, `ADMIN`, `RELEASE_ENGINEER`, or `VIEWER`. Allocating the first user to an `unassigned` org promotes them to `OWNER`.
   - **Deallocate User (`DELETE /api/v1/superadmin/orgs/:orgId/members/:userId`)**: Removes a user from an organization, reconciles `defaultOrgId` and active sessions, and returns `org.ownerId` to `'unassigned'` when 0 members remain.
   - **Transfer Ownership (`POST /api/v1/superadmin/orgs/:orgId/transfer`)**: Transfers `ownerId` to another user or returns the org to the `'unassigned'` Super-Admin holding pool, with configurable previous-owner disposition (`DEMOTE_TO_ADMIN` or `REMOVE_ACCESS`).
   - **Deep Clone Organization (`POST /api/v1/superadmin/orgs/:orgId/clone`)**: Clones organization quotas, properties, Catchpoint test suites, folders, and gate waiver rules (`cloneOrgNamespaceByAdmin`) with selectable allocation mode (`UNASSIGNED`, `SAME_MEMBERS`, or `SPECIFIC_USER`).
4. **Super-Admin God Mode in Usual SaaS UI (`/`)**:
   - The Super-Admin can sign directly into the standard SaaS UI (`/`) using their Super-Admin username & password (`POST /api/v1/saas/auth/login` verifies `defaultSuperAdminManager.authenticate` first) OR launch `/` in God Mode via **"Open Usual UI (God Mode)"** from `/super-admin` (`POST /api/v1/superadmin/auth/god-mode-session`).
   - In God Mode (`context.isSuperAdminGodMode === true`), the Super-Admin sees **all** organizations across the entire platform (including `unassigned` 0-member organizations), can switch into any organization without membership restrictions, and holds `superadmin:god_mode`, `superadmin:reset_quotas`, and `superadmin:change_plan_tier` permissions.
5. **Super-Admin-Only Quota Reset & Plan Tier Override RBAC**:
   - Regular SaaS users (`!context.isSuperAdminGodMode`, even with organization `OWNER` role) are strictly prohibited from resetting quota counters, overriding plan tiers, posting manual synthetic ledger adjustments, or quick-switching accounts without passwords.
   - `SaaSUsageConsumptionView.tsx` hides `Reset Usage`, `consumption-tier-switcher`, and manual ledger injection controls for regular users (rendering a read-only plan badge instead), and `server.ts` enforces `403 Forbidden` on `POST /api/v1/saas/orgs/:orgId/capacity/configure`, `POST /api/v1/saas/orgs/:orgId/consumption/record`, and `POST /api/v1/saas/auth/quick-switch` unless the caller is authenticated in Super-Admin God Mode.

---

## 12. Enterprise Toast & In-App Notification Center Architecture

Implemented in `src/engine/notificationEngine.ts`, `src/components/NotificationCenterDrawer.tsx`, and `src/components/TopBar.tsx`:

1. **Two-Tier Notification Pipeline (Transient Sonner Toasts + Persistent In-App Center)**:
   - Rather than relying solely on ephemeral 3-to-5-second toasts that disappear from view, every platform notification is dispatched concurrently through a **two-tier pipeline**:
     1. **Modern Sonner Toast**: Positioned at `bottom-right` with `closeButton`, `richColors`, explicit semantic text contrast (> 7:1 WCAG AAA in `src/index.css`), and direct inline action buttons.
     2. **Persistent In-App Notification Center**: Preserved in memory and synced to `localStorage` (`srg_notifications_v1`), allowing operators to review alerts across sessions, filter by severity or category, mark as read/unread, and copy incident trace IDs.
2. **Standardized Taxonomy & Categories**:
   - `GATE_RUN`: Synthetic canary completions, 3-dim release gate verdicts, and diff regressions.
   - `QUOTA_CAPACITY`: Daily run limits (75% warning, 100% capacity block), monthly AI evaluation limits, and burst throttles.
   - `TENANT_RBAC`: Multi-org tenant switches, user allocations, role updates, and ownership transfers.
   - `SECURITY_AUDIT`: Zero-secret reproduction stripping, HMAC Bearer token authentications, and API key revocations.
   - `SYSTEM_PROBE`: Edge PoP latencies, Prometheus collector heartbeats, and WebSocket telemetry sync.
3. **Web Audio Synthesizer Chime**:
   - Built with native Web Audio API oscillators (`playNotificationChime`), emitting pleasant harmonic sine-wave tones for successes (523Hz → 659Hz) and gentle minor alerts for warnings/errors (440Hz → 311Hz).
   - Audio is toggleable via the Notification Center toolbar (`Volume2` / `VolumeX`) with preference persisted to `localStorage` (`srg_notifications_audio_enabled`), muted safely if audio context is restricted.
4. **Accessible In-App Drawer & Navigation Rail Integration**:
   - **Top Navigation Bell Tile (`TopBar.tsx`)**: Displays a dedicated `Bell` icon tile (`data-testid="topbar-open-notifications"`) in the utility cluster, equipped with a live unread badge counter (`data-testid="topbar-notif-unread-badge"`) displaying unread alert counts (`1`..`9+`).
   - **Keyboard Shortcuts**: Pressing `N` (when outside form inputs) or selecting `Notification Center` in the Quick Command Palette (`⌘K`) immediately opens the drawer; `Escape` closes it.
   - **Actionable Deep-Links**: Every notification can supply an `actionLabel` and `actionViewMode` (e.g. `1. Sites`, `2. Compare`, `Usage & Limits`), navigating the workspace immediately upon click.



