/**
 * ============================================================================
 * SUPER-ADMIN CONTROL PLANE ENGINE (MULTI-TENANT GOVERNANCE, RUM & VERBOSE LOGS)
 * ============================================================================
 * Pure, decoupled engine powering the dedicated `/super-admin` SaaS Control Plane:
 * 1. Secret-Backed Super-Admin Authentication (`process.env.SAAS_ADMIN_USERNAME` +
 *    `process.env.SAAS_ADMIN_PASSWORD` / `SAAS_ADMIN_PASSCODE`) with `scrypt` hashing,
 *    constant-time `crypto.timingSafeEqual`, one-time first-run bootstrap claim lock
 *    when env secrets are not yet configured, and HMAC-SHA256 signed Bearer tokens.
 * 2. Real User Monitoring (RUM) & Core Web Vitals Aggregator (`LCP`, `INP`, `CLS`,
 *    `FCP`, `TTFB`, Apdex score, ECharts 6 time-series buckets, route & PoP breakdown).
 * 3. Verbose Structured Logging Ring-Buffer (`TRACE`, `DEBUG`, `INFO`, `WARN`, `ERROR`,
 *    `AUDIT`) with nanosecond/millisecond trace correlation and NDJSON export.
 * ============================================================================
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const IS_BROWSER = typeof window !== 'undefined';

export type WebVitalMetricKey = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';
export type WebVitalRating = 'GOOD' | 'NEEDS_IMPROVEMENT' | 'POOR';

export interface RumTelemetrySample {
  id: string;
  timestamp: string;
  sessionId: string;
  orgId: string;
  userId: string;
  route: string;
  eventType: 'pageview' | 'web-vital' | 'route-change' | 'api-call' | 'js-error';
  lcpMs?: number;
  inpMs?: number;
  clsScore?: number;
  fcpMs?: number;
  ttfbMs?: number;
  apiPath?: string;
  apiStatus?: number;
  apiLatencyMs?: number;
  errorMessage?: string;
  popCode: string;
  userAgent: string;
  viewport: string;
}

export interface PercentileStats {
  p50: number;
  p75: number;
  p95: number;
  p99: number;
  avg: number;
  count: number;
}

export interface VitalScorecardItem {
  key: WebVitalMetricKey;
  label: string;
  unit: 'ms' | 'score';
  stats: PercentileStats;
  rating: WebVitalRating;
  goodThreshold: number;
  poorThreshold: number;
  goodPct: number;
  needsImprovementPct: number;
  poorPct: number;
}

export interface RumRouteBreakdown {
  route: string;
  pageviews: number;
  activeSessions: number;
  lcpP75Ms: number;
  inpP75Ms: number;
  ttfbP75Ms: number;
  clsP75: number;
  apdex: number;
  errorCount: number;
  rating: WebVitalRating;
}

export interface RumPopBreakdown {
  popCode: string;
  samples: number;
  ttfbP75Ms: number;
  lcpP75Ms: number;
  apdex: number;
}

export interface RumTimeSeriesBucket {
  bucketLabel: string;
  timestamp: string;
  lcpP75Ms: number;
  inpP75Ms: number;
  fcpP75Ms: number;
  ttfbP75Ms: number;
  pageviews: number;
  apiCalls: number;
  errors: number;
}

export interface RumDashboardAggregation {
  totalSamples: number;
  totalPageviews: number;
  uniqueSessions: number;
  uniqueOrgs: number;
  apdexScore: number;
  errorRatePct: number;
  avgApiLatencyMs: number;
  vitals: Record<WebVitalMetricKey, VitalScorecardItem>;
  timeSeries: RumTimeSeriesBucket[];
  routeBreakdown: RumRouteBreakdown[];
  popBreakdown: RumPopBreakdown[];
  recentSamples: RumTelemetrySample[];
}

export type VerboseLogLevel = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'AUDIT';
export type VerboseLogSubsystem =
  | 'HTTP'
  | 'AUTH'
  | 'SYNTHETICS'
  | 'VLM-JUDGE'
  | 'MCP-RPC'
  | 'TENANT-QUOTA'
  | 'SUPERADMIN'
  | 'RUM';

export interface VerboseLogEntry {
  id: string;
  seq: number;
  timestamp: string;
  traceId: string;
  spanId: string;
  level: VerboseLogLevel;
  subsystem: VerboseLogSubsystem;
  orgId: string;
  userId: string;
  method?: string;
  path?: string;
  statusCode?: number;
  latencyMs?: number;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface VerboseLogQueryFilter {
  level?: VerboseLogLevel | 'ALL';
  subsystem?: VerboseLogSubsystem | 'ALL';
  orgId?: string;
  search?: string;
  limit?: number;
}

export interface SuperAdminClaimRecord {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  claimedAt: string;
}

export interface SuperAdminAuthPosture {
  configuredViaEnv: boolean;
  claimedOnServer: boolean;
  requiresFirstRunClaim: boolean;
  expectedUsernameHint: string;
  authSource: 'env-secrets' | 'claimed-scrypt-store' | 'unclaimed-first-run';
}

/**
 * Pure URL detector determining whether the current browser location targets the
 * dedicated Super-Admin Control Plane (`/super-admin` or `/admin`).
 * Normal customer routes (`/`, `/sites`, etc.) return `false` so customer users
 * see zero difference.
 */
export function isSuperAdminPath(pathname: string, hash = ''): boolean {
  const cleanPath = String(pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  const cleanHash = String(hash || '').trim().toLowerCase();
  if (
    cleanPath === '/super-admin' ||
    cleanPath.startsWith('/super-admin/') ||
    cleanPath === '/admin' ||
    cleanPath.startsWith('/admin/')
  ) {
    return true;
  }
  if (
    cleanHash === '#/super-admin' ||
    cleanHash.startsWith('#/super-admin/') ||
    cleanHash === '#/admin'
  ) {
    return true;
  }
  return false;
}

/**
 * Computes deterministic p50, p75, p95, p99, and mean for a numeric sample array.
 */
export function computePercentiles(values: number[]): PercentileStats {
  const finite = values.filter((v) => Number.isFinite(v) && v >= 0);
  if (finite.length === 0) {
    return { p50: 0, p75: 0, p95: 0, p99: 0, avg: 0, count: 0 };
  }
  const sorted = [...finite].sort((a, b) => a - b);
  const pick = (q: number): number => {
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil(q * sorted.length) - 1)
    );
    return Number(sorted[idx].toFixed(3));
  };
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    p50: pick(0.5),
    p75: pick(0.75),
    p95: pick(0.95),
    p99: pick(0.99),
    avg: Number((sum / sorted.length).toFixed(3)),
    count: sorted.length,
  };
}

/**
 * Classifies a Core Web Vital measurement against official Google Web Vitals thresholds:
 * - LCP: GOOD <= 2500ms, POOR > 4000ms
 * - INP: GOOD <= 200ms, POOR > 500ms
 * - CLS: GOOD <= 0.10, POOR > 0.25
 * - FCP: GOOD <= 1800ms, POOR > 3000ms
 * - TTFB: GOOD <= 800ms, POOR > 1800ms
 */
export function classifyWebVitalRating(
  key: WebVitalMetricKey,
  value: number
): WebVitalRating {
  const thresholds: Record<WebVitalMetricKey, { good: number; poor: number }> = {
    lcp: { good: 2500, poor: 4000 },
    inp: { good: 200, poor: 500 },
    cls: { good: 0.1, poor: 0.25 },
    fcp: { good: 1800, poor: 3000 },
    ttfb: { good: 800, poor: 1800 },
  };
  const t = thresholds[key];
  if (value <= t.good) return 'GOOD';
  if (value <= t.poor) return 'NEEDS_IMPROVEMENT';
  return 'POOR';
}

/**
 * Computes industry-standard Apdex score:
 * (Satisfied + 0.5 * Tolerating) / Total, where Satisfied <= T and Tolerating <= 4T.
 */
export function computeApdexScore(latenciesMs: number[], targetMs = 450): number {
  const finite = latenciesMs.filter((v) => Number.isFinite(v) && v >= 0);
  if (finite.length === 0) return 1;
  let satisfied = 0;
  let tolerating = 0;
  const frustratedLimit = targetMs * 4;
  for (const val of finite) {
    if (val <= targetMs) satisfied++;
    else if (val <= frustratedLimit) tolerating++;
  }
  return Number(((satisfied + 0.5 * tolerating) / finite.length).toFixed(3));
}

/**
 * Aggregates raw RUM telemetry samples into Core Web Vitals scorecards, ECharts time-series,
 * route breakdowns, and edge PoP distributions.
 */
export function aggregateRumMetrics(
  samples: RumTelemetrySample[]
): RumDashboardAggregation {
  const lcpVals: number[] = [];
  const inpVals: number[] = [];
  const clsVals: number[] = [];
  const fcpVals: number[] = [];
  const ttfbVals: number[] = [];
  const apiLatencies: number[] = [];

  const sessionSet = new Set<string>();
  const orgSet = new Set<string>();
  let pageviews = 0;
  let errorCount = 0;

  const byRoute = new Map<
    string,
    {
      lcp: number[];
      inp: number[];
      ttfb: number[];
      cls: number[];
      sessions: Set<string>;
      pageviews: number;
      errors: number;
    }
  >();

  const byPop = new Map<
    string,
    {
      ttfb: number[];
      lcp: number[];
      samples: number;
    }
  >();

  for (const s of samples) {
    sessionSet.add(s.sessionId);
    orgSet.add(s.orgId || 'org-global-edge');
    if (s.eventType === 'pageview' || s.eventType === 'route-change' || s.eventType === 'web-vital') {
      pageviews++;
    }
    if (s.eventType === 'js-error' || (s.apiStatus && s.apiStatus >= 500)) {
      errorCount++;
    }
    if (typeof s.lcpMs === 'number') lcpVals.push(s.lcpMs);
    if (typeof s.inpMs === 'number') inpVals.push(s.inpMs);
    if (typeof s.clsScore === 'number') clsVals.push(s.clsScore);
    if (typeof s.fcpMs === 'number') fcpVals.push(s.fcpMs);
    if (typeof s.ttfbMs === 'number') ttfbVals.push(s.ttfbMs);
    if (typeof s.apiLatencyMs === 'number') apiLatencies.push(s.apiLatencyMs);

    const routeKey = s.route || '1. Sites';
    let rEntry = byRoute.get(routeKey);
    if (!rEntry) {
      rEntry = {
        lcp: [],
        inp: [],
        ttfb: [],
        cls: [],
        sessions: new Set(),
        pageviews: 0,
        errors: 0,
      };
      byRoute.set(routeKey, rEntry);
    }
    rEntry.sessions.add(s.sessionId);
    if (s.eventType === 'pageview' || s.eventType === 'route-change' || s.eventType === 'web-vital') {
      rEntry.pageviews++;
    }
    if (s.eventType === 'js-error') rEntry.errors++;
    if (typeof s.lcpMs === 'number') rEntry.lcp.push(s.lcpMs);
    if (typeof s.inpMs === 'number') rEntry.inp.push(s.inpMs);
    if (typeof s.ttfbMs === 'number') rEntry.ttfb.push(s.ttfbMs);
    if (typeof s.clsScore === 'number') rEntry.cls.push(s.clsScore);

    const popKey = (s.popCode || 'IAD').toUpperCase();
    let pEntry = byPop.get(popKey);
    if (!pEntry) {
      pEntry = { ttfb: [], lcp: [], samples: 0 };
      byPop.set(popKey, pEntry);
    }
    pEntry.samples++;
    if (typeof s.ttfbMs === 'number') pEntry.ttfb.push(s.ttfbMs);
    if (typeof s.lcpMs === 'number') pEntry.lcp.push(s.lcpMs);
  }

  const buildVitalItem = (
    key: WebVitalMetricKey,
    label: string,
    unit: 'ms' | 'score',
    vals: number[],
    goodThreshold: number,
    poorThreshold: number
  ): VitalScorecardItem => {
    const stats = computePercentiles(vals);
    const rating = classifyWebVitalRating(key, stats.p75);
    let good = 0;
    let needs = 0;
    let poor = 0;
    for (const v of vals) {
      const r = classifyWebVitalRating(key, v);
      if (r === 'GOOD') good++;
      else if (r === 'NEEDS_IMPROVEMENT') needs++;
      else poor++;
    }
    const denom = Math.max(1, vals.length);
    return {
      key,
      label,
      unit,
      stats,
      rating,
      goodThreshold,
      poorThreshold,
      goodPct: Math.round((good / denom) * 100),
      needsImprovementPct: Math.round((needs / denom) * 100),
      poorPct: Math.max(
        0,
        100 - Math.round((good / denom) * 100) - Math.round((needs / denom) * 100)
      ),
    };
  };

  const vitals: Record<WebVitalMetricKey, VitalScorecardItem> = {
    lcp: buildVitalItem('lcp', 'Largest Contentful Paint (LCP)', 'ms', lcpVals, 2500, 4000),
    inp: buildVitalItem('inp', 'Interaction to Next Paint (INP)', 'ms', inpVals, 200, 500),
    cls: buildVitalItem('cls', 'Cumulative Layout Shift (CLS)', 'score', clsVals, 0.1, 0.25),
    fcp: buildVitalItem('fcp', 'First Contentful Paint (FCP)', 'ms', fcpVals, 1800, 3000),
    ttfb: buildVitalItem('ttfb', 'Time to First Byte (TTFB)', 'ms', ttfbVals, 800, 1800),
  };

  const routeBreakdown: RumRouteBreakdown[] = Array.from(byRoute.entries())
    .map(([route, data]) => {
      const lcpStats = computePercentiles(data.lcp);
      const inpStats = computePercentiles(data.inp);
      const ttfbStats = computePercentiles(data.ttfb);
      const clsStats = computePercentiles(data.cls);
      return {
        route,
        pageviews: Math.max(1, data.pageviews),
        activeSessions: data.sessions.size,
        lcpP75Ms: Math.round(lcpStats.p75),
        inpP75Ms: Math.round(inpStats.p75),
        ttfbP75Ms: Math.round(ttfbStats.p75),
        clsP75: Number(clsStats.p75.toFixed(3)),
        apdex: computeApdexScore(data.lcp, 1800),
        errorCount: data.errors,
        rating: classifyWebVitalRating('lcp', lcpStats.p75),
      };
    })
    .sort((a, b) => b.pageviews - a.pageviews);

  const popBreakdown: RumPopBreakdown[] = Array.from(byPop.entries())
    .map(([popCode, data]) => {
      const ttfbStats = computePercentiles(data.ttfb);
      const lcpStats = computePercentiles(data.lcp);
      return {
        popCode,
        samples: data.samples,
        ttfbP75Ms: Math.round(ttfbStats.p75),
        lcpP75Ms: Math.round(lcpStats.p75),
        apdex: computeApdexScore(data.lcp, 1800),
      };
    })
    .sort((a, b) => b.samples - a.samples);

  // Group into 8 chronological buckets for ECharts 6 visualization
  const sortedSamples = [...samples].sort((a, b) =>
    a.timestamp.localeCompare(b.timestamp)
  );
  const bucketCount = Math.min(8, Math.max(1, sortedSamples.length));
  const chunkSize = Math.max(1, Math.ceil(sortedSamples.length / bucketCount));
  const timeSeries: RumTimeSeriesBucket[] = [];

  for (let i = 0; i < sortedSamples.length; i += chunkSize) {
    const slice = sortedSamples.slice(i, i + chunkSize);
    if (slice.length === 0) continue;
    const lastTs = slice[slice.length - 1].timestamp;
    const d = new Date(lastTs);
    const label = Number.isNaN(d.getTime())
      ? `T-${timeSeries.length + 1}`
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    timeSeries.push({
      bucketLabel: label,
      timestamp: lastTs,
      lcpP75Ms: Math.round(
        computePercentiles(
          slice.map((s) => s.lcpMs).filter((v): v is number => typeof v === 'number')
        ).p75
      ),
      inpP75Ms: Math.round(
        computePercentiles(
          slice.map((s) => s.inpMs).filter((v): v is number => typeof v === 'number')
        ).p75
      ),
      fcpP75Ms: Math.round(
        computePercentiles(
          slice.map((s) => s.fcpMs).filter((v): v is number => typeof v === 'number')
        ).p75
      ),
      ttfbP75Ms: Math.round(
        computePercentiles(
          slice.map((s) => s.ttfbMs).filter((v): v is number => typeof v === 'number')
        ).p75
      ),
      pageviews: slice.filter(
        (s) => s.eventType === 'pageview' || s.eventType === 'route-change' || s.eventType === 'web-vital'
      ).length,
      apiCalls: slice.filter((s) => s.eventType === 'api-call').length,
      errors: slice.filter((s) => s.eventType === 'js-error').length,
    });
  }

  const apdexScore = computeApdexScore(lcpVals, 1800);
  const errorRatePct = Number(
    ((errorCount / Math.max(1, samples.length)) * 100).toFixed(2)
  );
  const avgApiLatencyMs = Math.round(computePercentiles(apiLatencies).avg);

  return {
    totalSamples: samples.length,
    totalPageviews: Math.max(pageviews, 1),
    uniqueSessions: sessionSet.size,
    uniqueOrgs: orgSet.size,
    apdexScore,
    errorRatePct,
    avgApiLatencyMs,
    vitals,
    timeSeries,
    routeBreakdown,
    popBreakdown,
    recentSamples: [...samples].slice(0, 60),
  };
}

/**
 * Pure filter and search engine for verbose structured logs.
 */
export function queryVerboseLogs(
  logs: VerboseLogEntry[],
  filter: VerboseLogQueryFilter = {}
): VerboseLogEntry[] {
  const levelFilter = filter.level && filter.level !== 'ALL' ? filter.level : null;
  const subFilter =
    filter.subsystem && filter.subsystem !== 'ALL' ? filter.subsystem : null;
  const orgFilter = filter.orgId && filter.orgId !== 'ALL' ? filter.orgId.toLowerCase() : null;
  const q = (filter.search || '').trim().toLowerCase();
  const limit = filter.limit ?? 200;

  const out: VerboseLogEntry[] = [];
  for (const entry of logs) {
    if (levelFilter && entry.level !== levelFilter) continue;
    if (subFilter && entry.subsystem !== subFilter) continue;
    if (orgFilter && entry.orgId.toLowerCase() !== orgFilter) continue;
    if (q) {
      const hay = `${entry.traceId} ${entry.level} ${entry.subsystem} ${entry.orgId} ${entry.userId} ${entry.method || ''} ${entry.path || ''} ${entry.message}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Formats verbose logs as newline-delimited JSON (NDJSON) for SIEM/Datadog/OpenTelemetry export.
 */
export function formatVerboseLogsAsNdjson(logs: VerboseLogEntry[]): string {
  return logs.map((l) => JSON.stringify(l)).join('\n');
}

/**
 * Creates baseline RUM telemetry samples across the 5 SaaS workspace routes and global edge PoPs.
 */
export function createSeedRumSamples(): RumTelemetrySample[] {
  const routes = [
    '1. Sites',
    '2. Compare',
    '3. Configure',
    '4. Automate',
    '5. About',
  ];
  const pops = ['IAD', 'SFO', 'LHR', 'FRA', 'NRT', 'SIN', 'SYD'];
  const orgs = ['org-global-edge', 'org-emea-cloud', 'org-apac-digital'];
  const users = ['usr-01-principal', 'usr-02-sre', 'usr-03-qa'];
  const now = Date.now();
  const samples: RumTelemetrySample[] = [];

  for (let i = 0; i < 24; i++) {
    const route = routes[i % routes.length];
    const pop = pops[i % pops.length];
    const orgId = orgs[i % orgs.length];
    const userId = users[i % users.length];
    const ts = new Date(now - (24 - i) * 45_000).toISOString();
    const baseTtfb = 95 + (i % 5) * 28;
    const baseFcp = baseTtfb + 310 + (i % 4) * 65;
    const baseLcp = baseFcp + 480 + (i % 6) * 140;
    const baseInp = 36 + (i % 5) * 22;
    const baseCls = Number((0.012 + (i % 4) * 0.015).toFixed(3));

    samples.unshift({
      id: `rum-seed-${i + 1}`,
      timestamp: ts,
      sessionId: `sess-${(i % 6) + 1}`,
      orgId,
      userId,
      route,
      eventType: i % 4 === 0 ? 'api-call' : 'web-vital',
      lcpMs: baseLcp,
      inpMs: baseInp,
      clsScore: baseCls,
      fcpMs: baseFcp,
      ttfbMs: baseTtfb,
      apiPath: i % 4 === 0 ? '/api/v1/compare' : '/api/v1/properties',
      apiStatus: 200,
      apiLatencyMs: 42 + (i % 7) * 14,
      popCode: pop,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 Chrome/131.0',
      viewport: '1440x900',
    });
  }

  return samples;
}

/**
 * Creates baseline verbose structured log entries covering HTTP, AUTH, SYNTHETICS, VLM-JUDGE, MCP-RPC, and TENANT-QUOTA.
 */
export function createSeedVerboseLogs(): VerboseLogEntry[] {
  const now = Date.now();
  const seeds: Array<{
    level: VerboseLogLevel;
    subsystem: VerboseLogSubsystem;
    orgId: string;
    userId: string;
    method: string;
    path: string;
    statusCode: number;
    latencyMs: number;
    message: string;
    metadata?: Record<string, unknown>;
  }> = [
    {
      level: 'INFO',
      subsystem: 'SYNTHETICS',
      orgId: 'org-global-edge',
      userId: 'usr-01-principal',
      method: 'POST',
      path: '/api/v1/synthetics/canaries/fan-out',
      statusCode: 200,
      latencyMs: 184,
      message: 'Executed managed edge canary pair ak-www-prod-stg <-> ak-www-prod-prd across PoP IAD (23.48.201.18)',
      metadata: { popCode: 'IAD', checksEvaluated: 8, verdict: 'NO-GO' },
    },
    {
      level: 'DEBUG',
      subsystem: 'VLM-JUDGE',
      orgId: 'org-global-edge',
      userId: 'usr-01-principal',
      method: 'POST',
      path: '/api/v1/judge/nova-lite',
      statusCode: 200,
      latencyMs: 12,
      message: 'Cost-Gate 0.1% pixel short-circuit triggered on check T02 (pixelDiff=0.04% <= 0.10%) — $0.00 VLM token cost',
      metadata: { testId: 'T02', pixelDiffPct: 0.04, costUsd: 0 },
    },
    {
      level: 'WARN',
      subsystem: 'VLM-JUDGE',
      orgId: 'org-global-edge',
      userId: 'usr-01-principal',
      method: 'POST',
      path: '/api/v1/judge/nova-lite',
      statusCode: 200,
      latencyMs: 642,
      message: 'Pixel diff 3.84% > 0.10% gate on T03; invoked multimodal VLM 10-parameter rubric -> verdict=different',
      metadata: { testId: 'T03', pixelDiffPct: 3.84, model: 'gemini-2.5-flash' },
    },
    {
      level: 'INFO',
      subsystem: 'MCP-RPC',
      orgId: 'org-global-edge',
      userId: 'mcp-studio',
      method: 'POST',
      path: '/api/v1/mcp/rpc',
      statusCode: 200,
      latencyMs: 19,
      message: 'MCP JSON-RPC 2.0 tools/call manage_environment (action=list, appId=www) succeeded',
      metadata: { jsonrpcId: 'mcp-manage_environment', protocolVersion: '2025-03-26' },
    },
    {
      level: 'AUDIT',
      subsystem: 'TENANT-QUOTA',
      orgId: 'org-global-edge',
      userId: 'usr-01-principal',
      method: 'GET',
      path: '/api/v1/saas/namespaces/org-global-edge',
      statusCode: 200,
      latencyMs: 8,
      message: 'Verified SHA-256 cryptographic hash-chain ledger integrity for namespace urn:release-gate:workspace:global-edge:org-global-edge',
      metadata: { ledgerValid: true, planTier: 'ENTERPRISE' },
    },
    {
      level: 'INFO',
      subsystem: 'RUM',
      orgId: 'org-global-edge',
      userId: 'usr-01-principal',
      method: 'POST',
      path: '/api/v1/rum/collect',
      statusCode: 202,
      latencyMs: 4,
      message: 'Ingested Real User Monitoring Core Web Vitals batch (LCP=1420ms GOOD, INP=58ms GOOD, CLS=0.024 GOOD)',
      metadata: { route: '1. Sites', popCode: 'IAD' },
    },
  ];

  return seeds.map((s, idx) => ({
    id: `vlog-seed-${idx + 1}`,
    seq: idx + 1,
    timestamp: new Date(now - (seeds.length - idx) * 15_000).toISOString(),
    traceId: `tr-${(100000 + idx * 7919).toString(16)}8f4a2b`,
    spanId: `sp-${(4000 + idx * 131).toString(16)}`,
    ...s,
  }));
}

/**
 * Server-side Super-Admin Control Plane Manager:
 * - Secret-backed authentication (`process.env.SAAS_ADMIN_USERNAME` + `process.env.SAAS_ADMIN_PASSWORD` / `SAAS_ADMIN_PASSCODE`)
 * - First-run scrypt claim store fallback when env secrets are unset
 * - Signed Bearer token issuance & verification
 * - Live RUM telemetry buffer & Verbose Log ring buffer
 */
export class SuperAdminControlPlaneManager {
  private readonly signingSecret: Buffer;
  private readonly claimFilePath: string;
  private claimedRecord: SuperAdminClaimRecord | null = null;
  private readonly revokedTokens = new Set<string>();
  private rumSamples: RumTelemetrySample[] = [];
  private verboseLogs: VerboseLogEntry[] = [];
  private logSeq = 100;

  constructor(options?: { claimFilePath?: string; signingSecret?: string }) {
    if (IS_BROWSER) {
      this.signingSecret = null as unknown as Buffer;
      this.claimFilePath = '';
      this.rumSamples = [];
      this.verboseLogs = [];
      return;
    }

    const secretSeed =
      options?.signingSecret || process.env.SAAS_ADMIN_SESSION_SECRET || '';
    this.signingSecret =
      secretSeed.length >= 16
        ? Buffer.from(secretSeed, 'utf8')
        : crypto.randomBytes(32);

    this.claimFilePath =
      options?.claimFilePath ??
      path.resolve(
        process.env.DATA_DIR || path.join(process.cwd(), '.data'),
        'super-admin-claim.json'
      );

    this.loadClaimRecord();
    this.rumSamples = createSeedRumSamples();
    this.verboseLogs = createSeedVerboseLogs();
  }

  private loadClaimRecord(): void {
    if (IS_BROWSER || !this.claimFilePath) return;
    try {
      if (fs.existsSync(this.claimFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.claimFilePath, 'utf8'));
        if (raw && typeof raw.username === 'string' && typeof raw.passwordHash === 'string') {
          this.claimedRecord = raw as SuperAdminClaimRecord;
          return;
        }
      }
      this.claimedRecord = null;
    } catch {
      this.claimedRecord = null;
    }
  }

  private saveClaimRecord(record: SuperAdminClaimRecord): void {
    this.claimedRecord = record;
    if (IS_BROWSER || !this.claimFilePath) return;
    try {
      const dir = path.dirname(this.claimFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.claimFilePath, JSON.stringify(record, null, 2), 'utf8');
    } catch {
      // Non-fatal in read-only container
    }
  }

  private isConfiguredSecretValue(raw: string | undefined): boolean {
    if (!raw) return false;
    const val = raw.trim();
    if (!val) return false;
    if (/^(YOUR_|<|changeme|placeholder|todo|none|null|undefined)/i.test(val)) {
      return false;
    }
    return true;
  }

  private getEnvSecretCredentials(): { username: string; password: string } | null {
    if (IS_BROWSER) return null;
    const rawUser = (process.env.SAAS_ADMIN_USERNAME || '').trim();
    const rawPass = (process.env.SAAS_ADMIN_PASSWORD || '').trim();
    const rawPasscode = (process.env.SAAS_ADMIN_PASSCODE || '').trim();

    const hasRealPass = this.isConfiguredSecretValue(rawPass);
    const hasRealUser = this.isConfiguredSecretValue(rawUser);
    const hasRealPasscode = this.isConfiguredSecretValue(rawPasscode);

    if (hasRealPass) {
      return {
        username: hasRealUser ? rawUser : 'superadmin',
        password: rawPass,
      };
    }

    if (hasRealUser && hasRealPasscode) {
      return {
        username: rawUser,
        password: rawPasscode,
      };
    }

    return null;
  }

  public getAuthPosture(): SuperAdminAuthPosture {
    this.loadClaimRecord();
    const envCreds = this.getEnvSecretCredentials();
    if (envCreds) {
      return {
        configuredViaEnv: true,
        claimedOnServer: Boolean(this.claimedRecord),
        requiresFirstRunClaim: false,
        expectedUsernameHint: envCreds.username,
        authSource: 'env-secrets',
      };
    }
    if (this.claimedRecord) {
      return {
        configuredViaEnv: false,
        claimedOnServer: true,
        requiresFirstRunClaim: false,
        expectedUsernameHint: this.claimedRecord.username,
        authSource: 'claimed-scrypt-store',
      };
    }
    const rawUser = !IS_BROWSER ? (process.env.SAAS_ADMIN_USERNAME || '').trim() : '';
    const defaultUser = this.isConfiguredSecretValue(rawUser) ? rawUser : 'superadmin';
    return {
      configuredViaEnv: false,
      claimedOnServer: false,
      requiresFirstRunClaim: true,
      expectedUsernameHint: defaultUser,
      authSource: 'unclaimed-first-run',
    };
  }

  /**
   * One-time bootstrap claim when `SAAS_ADMIN_PASSWORD` / `SAAS_ADMIN_PASSCODE` is unset.
   * Atomically hashes and persists the first admin-chosen username and password via `scrypt`
   * and locks itself once claimed.
   */
  public claimFirstRunCredentials(input: {
    username: string;
    password: string;
  }): {
    ok: boolean;
    token?: string;
    username?: string;
    error?: string;
  } {
    const posture = this.getAuthPosture();
    if (!posture.requiresFirstRunClaim) {
      return {
        ok: false,
        error:
          'Super-Admin credentials are already locked via environment secrets or prior claim.',
      };
    }
    const cleanUser = String(input.username || '').trim();
    const cleanPass = String(input.password || '');
    if (cleanUser.length < 3) {
      return { ok: false, error: 'Super-Admin username must be at least 3 characters.' };
    }
    if (cleanPass.length < 8) {
      return { ok: false, error: 'Super-Admin password must be at least 8 characters.' };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(cleanPass, salt, 64).toString('hex');
    const record: SuperAdminClaimRecord = {
      username: cleanUser,
      passwordSalt: salt,
      passwordHash: hash,
      claimedAt: new Date().toISOString(),
    };
    this.saveClaimRecord(record);

    const token = this.issueBearerToken(cleanUser);
    this.appendVerboseLog({
      level: 'AUDIT',
      subsystem: 'SUPERADMIN',
      orgId: 'control-plane',
      userId: cleanUser,
      method: 'POST',
      path: '/api/v1/superadmin/auth/claim',
      statusCode: 200,
      latencyMs: 6,
      message: `Claimed and locked initial Super-Admin credentials (scrypt-64) for "${cleanUser}"`,
    });

    return { ok: true, token, username: cleanUser };
  }

  /**
   * Verifies Super-Admin username & password against `process.env` secrets (always taking
   * precedence when configured) or the claimed `scrypt` store using constant-time comparison.
   */
  public authenticate(input: {
    username: string;
    password: string;
  }): {
    authenticated: boolean;
    token?: string;
    username?: string;
    authSource?: SuperAdminAuthPosture['authSource'];
    error?: string;
  } {
    this.loadClaimRecord();
    const cleanUser = String(input.username || '').trim();
    const cleanPass = String(input.password || '');
    if (!cleanUser || !cleanPass) {
      return {
        authenticated: false,
        error: 'Super-Admin username and password are required.',
      };
    }

    const envCreds = this.getEnvSecretCredentials();
    if (envCreds) {
      const userDigestA = crypto.createHash('sha256').update(cleanUser).digest();
      const userDigestB = crypto.createHash('sha256').update(envCreds.username).digest();
      const passDigestA = crypto.createHash('sha256').update(cleanPass).digest();
      const passDigestB = crypto.createHash('sha256').update(envCreds.password).digest();

      const userMatch = crypto.timingSafeEqual(userDigestA, userDigestB);
      const passMatch = crypto.timingSafeEqual(passDigestA, passDigestB);

      if (!userMatch || !passMatch) {
        this.appendVerboseLog({
          level: 'WARN',
          subsystem: 'SUPERADMIN',
          orgId: 'control-plane',
          userId: cleanUser,
          method: 'POST',
          path: '/api/v1/superadmin/auth/login',
          statusCode: 401,
          latencyMs: 4,
          message: `Rejected Super-Admin login attempt for "${cleanUser}" against environment secrets`,
        });
        return {
          authenticated: false,
          error: 'Invalid Super-Admin username or password from secrets.',
        };
      }

      const token = this.issueBearerToken(envCreds.username);
      this.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: 'control-plane',
        userId: envCreds.username,
        method: 'POST',
        path: '/api/v1/superadmin/auth/login',
        statusCode: 200,
        latencyMs: 5,
        message: `Authenticated Super-Admin "${envCreds.username}" via server environment secrets`,
      });
      return {
        authenticated: true,
        token,
        username: envCreds.username,
        authSource: 'env-secrets',
      };
    }

    if (this.claimedRecord) {
      const userDigestA = crypto.createHash('sha256').update(cleanUser).digest();
      const userDigestB = crypto
        .createHash('sha256')
        .update(this.claimedRecord.username)
        .digest();
      const candidateHash = crypto.scryptSync(
        cleanPass,
        this.claimedRecord.passwordSalt,
        64
      );
      const storedHash = Buffer.from(this.claimedRecord.passwordHash, 'hex');

      const userMatch = crypto.timingSafeEqual(userDigestA, userDigestB);
      const passMatch =
        storedHash.length === candidateHash.length &&
        crypto.timingSafeEqual(candidateHash, storedHash);

      if (!userMatch || !passMatch) {
        this.appendVerboseLog({
          level: 'WARN',
          subsystem: 'SUPERADMIN',
          orgId: 'control-plane',
          userId: cleanUser,
          method: 'POST',
          path: '/api/v1/superadmin/auth/login',
          statusCode: 401,
          latencyMs: 7,
          message: `Rejected Super-Admin login attempt for "${cleanUser}" against claimed scrypt store`,
        });
        return {
          authenticated: false,
          error: 'Invalid Super-Admin username or password.',
        };
      }

      const token = this.issueBearerToken(this.claimedRecord.username);
      this.appendVerboseLog({
        level: 'AUDIT',
        subsystem: 'SUPERADMIN',
        orgId: 'control-plane',
        userId: this.claimedRecord.username,
        method: 'POST',
        path: '/api/v1/superadmin/auth/login',
        statusCode: 200,
        latencyMs: 6,
        message: `Authenticated Super-Admin "${this.claimedRecord.username}" via claimed scrypt store`,
      });
      return {
        authenticated: true,
        token,
        username: this.claimedRecord.username,
        authSource: 'claimed-scrypt-store',
      };
    }

    return {
      authenticated: false,
      error:
        'Super-Admin credentials have not been claimed yet. Complete first-run setup or configure SAAS_ADMIN_USERNAME and SAAS_ADMIN_PASSWORD in Secrets.',
    };
  }

  public issueBearerToken(username: string, ttlMs = 8 * 60 * 60 * 1000): string {
    const payloadObj = {
      sub: username,
      role: 'SAAS_SUPER_ADMIN',
      iat: Date.now(),
      exp: Date.now() + ttlMs,
      jti: crypto.randomBytes(8).toString('hex'),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payloadB64)
      .digest('base64url');
    return `sadm_${payloadB64}.${sig}`;
  }

  public verifyBearerToken(rawToken?: string | null): {
    valid: boolean;
    username?: string;
    error?: string;
  } {
    const clean = String(rawToken || '')
      .replace(/^Bearer\s+/i, '')
      .trim();
    if (!clean.startsWith('sadm_') || !clean.includes('.')) {
      return { valid: false, error: 'Missing or malformed Super-Admin Bearer token.' };
    }
    if (this.revokedTokens.has(clean)) {
      return { valid: false, error: 'Super-Admin session token has been revoked.' };
    }
    const body = clean.slice('sadm_'.length);
    const [payloadB64, sig] = body.split('.');
    if (!payloadB64 || !sig) {
      return { valid: false, error: 'Invalid token structure.' };
    }
    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payloadB64)
      .digest('base64url');
    const sigBufA = Buffer.from(sig);
    const sigBufB = Buffer.from(expectedSig);
    if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
      return { valid: false, error: 'Invalid token signature.' };
    }
    try {
      const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
        return { valid: false, error: 'Super-Admin token has expired.' };
      }
      return { valid: true, username: parsed.sub || 'superadmin' };
    } catch {
      return { valid: false, error: 'Corrupted token payload.' };
    }
  }

  public revokeBearerToken(rawToken?: string | null): void {
    const clean = String(rawToken || '')
      .replace(/^Bearer\s+/i, '')
      .trim();
    if (clean) {
      this.revokedTokens.add(clean);
    }
  }

  public recordRumSample(
    input: Partial<RumTelemetrySample> & { route?: string }
  ): RumTelemetrySample {
    const sample: RumTelemetrySample = {
      id: input.id || `rum-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timestamp: input.timestamp || new Date().toISOString(),
      sessionId: input.sessionId || 'sess-live',
      orgId: input.orgId || 'org-global-edge',
      userId: input.userId || 'anonymous',
      route: input.route || '1. Sites',
      eventType: input.eventType || 'web-vital',
      lcpMs: typeof input.lcpMs === 'number' ? input.lcpMs : undefined,
      inpMs: typeof input.inpMs === 'number' ? input.inpMs : undefined,
      clsScore: typeof input.clsScore === 'number' ? input.clsScore : undefined,
      fcpMs: typeof input.fcpMs === 'number' ? input.fcpMs : undefined,
      ttfbMs: typeof input.ttfbMs === 'number' ? input.ttfbMs : undefined,
      apiPath: input.apiPath,
      apiStatus: input.apiStatus,
      apiLatencyMs: input.apiLatencyMs,
      errorMessage: input.errorMessage,
      popCode: (input.popCode || 'IAD').toUpperCase(),
      userAgent: input.userAgent || 'Browser-RUM/1.0',
      viewport: input.viewport || '1440x900',
    };
    this.rumSamples.unshift(sample);
    if (this.rumSamples.length > 500) {
      this.rumSamples = this.rumSamples.slice(0, 500);
    }
    return sample;
  }

  public getRumDashboard(): RumDashboardAggregation {
    return aggregateRumMetrics(this.rumSamples);
  }

  public resetRumTelemetry(): RumDashboardAggregation {
    this.rumSamples = createSeedRumSamples();
    return this.getRumDashboard();
  }

  public appendVerboseLog(
    input: Omit<VerboseLogEntry, 'id' | 'seq' | 'timestamp' | 'traceId' | 'spanId'> & {
      traceId?: string;
      spanId?: string;
    }
  ): VerboseLogEntry {
    this.logSeq += 1;
    const entry: VerboseLogEntry = {
      id: `vlog-${this.logSeq}-${Date.now()}`,
      seq: this.logSeq,
      timestamp: new Date().toISOString(),
      traceId:
        input.traceId ||
        `tr-${crypto.randomBytes(6).toString('hex')}`,
      spanId:
        input.spanId ||
        `sp-${crypto.randomBytes(3).toString('hex')}`,
      level: input.level,
      subsystem: input.subsystem,
      orgId: input.orgId || 'org-global-edge',
      userId: input.userId || 'system',
      method: input.method,
      path: input.path,
      statusCode: input.statusCode,
      latencyMs: input.latencyMs,
      message: input.message,
      metadata: input.metadata,
    };
    this.verboseLogs.unshift(entry);
    if (this.verboseLogs.length > 600) {
      this.verboseLogs = this.verboseLogs.slice(0, 600);
    }
    if (typeof console !== 'undefined') {
      const color = entry.level === 'ERROR' ? '#f43f5e' : entry.level === 'WARN' ? '#f59e0b' : '#38bdf8';
      console.debug(
        `%c[VERBOSE LOG][${entry.level}][${entry.subsystem}]%c ${entry.message} (orgId=${entry.orgId}, user=${entry.userId}, latency=${entry.latencyMs}ms)`,
        `color: ${color}; font-weight: bold;`,
        'color: inherit;'
      );
    }
    return entry;
  }

  public getVerboseLogs(filter: VerboseLogQueryFilter = {}): VerboseLogEntry[] {
    return queryVerboseLogs(this.verboseLogs, filter);
  }

  public clearVerboseLogs(): void {
    this.verboseLogs = [];
  }
}

export const defaultSuperAdminManager = new SuperAdminControlPlaneManager();
