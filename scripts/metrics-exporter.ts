/**
 * Dedicated Prometheus & OpenMetrics Exporter Process for Grafana
 *
 * Usage:
 *   npx tsx scripts/metrics-exporter.ts [--port 9464] [--host 0.0.0.0]
 *
 * Endpoints:
 *   GET /metrics                 - Scrape all workspace namespaces (or ?workspace=<orgId|slug> / Bearer akg_live_...)
 *   GET /metrics/:workspaceId    - Scrape a single isolated workspace namespace
 *   GET /healthz                 - Exporter liveness & readiness probe
 *   GET /api/v1/exporter/status  - Exporter process telemetry (PID, uptime, scrape count)
 */

import http from 'node:http';
import { URL } from 'node:url';
import { DEFAULT_TEMPLATE_CONFIG, PROPERTY_TEST_SUITES } from '../src/config/template.config';
import { INITIAL_RULES, INITIAL_RUNS } from '../src/data/mockStore';
import { normalizeSuiteWithCatchpointDefaults } from '../src/engine/catchpointCatalog';
import {
  buildPrometheusMetricsPayload,
  OPENMETRICS_CONTENT_TYPE,
  PROMETHEUS_CONTENT_TYPE,
  type ExporterProcessHeartbeat,
  type WorkspaceMetricsSnapshotInput,
} from '../src/engine/metricsExporterEngine';
import { OrgNamespaceManager } from '../src/engine/orgNamespaceEngine';
import { SaaSTenantManager } from '../src/engine/saasTenantEngine';

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  const eq = process.argv.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
}

const rawPort =
  resolveCliArg('--port') ||
  process.env.METRICS_EXPORTER_PORT ||
  '9464';
const EXPORTER_PORT = Number.isFinite(Number(rawPort)) && Number(rawPort) > 0 ? Number(rawPort) : 9464;
const EXPORTER_HOST = resolveCliArg('--host') || process.env.METRICS_EXPORTER_HOST || '0.0.0.0';

const startedAt = new Date().toISOString();
let scrapeCount = 0;
let lastScrapeAt: string | null = null;
let lastScrapeDurationMs = 0;

function buildDefaultSuitesMap() {
  const map: Record<string, ReturnType<typeof normalizeSuiteWithCatchpointDefaults>> = {};
  for (const p of DEFAULT_TEMPLATE_CONFIG.properties) {
    map[p.id] = normalizeSuiteWithCatchpointDefaults(
      PROPERTY_TEST_SUITES[p.id] || DEFAULT_TEMPLATE_CONFIG.testSuite
    );
  }
  return map;
}

function loadLiveWorkspaceSnapshots(): {
  tenantMgr: SaaSTenantManager;
  nsMgr: OrgNamespaceManager;
  workspaces: WorkspaceMetricsSnapshotInput[];
} {
  const tenantMgr = new SaaSTenantManager();
  const nsMgr = new OrgNamespaceManager();
  const defaultSuites = buildDefaultSuitesMap();

  const allOrgs = tenantMgr.listAllOrganizations();
  for (const org of allOrgs) {
    const initialProps = DEFAULT_TEMPLATE_CONFIG.properties.filter((p) =>
      org.propertyIds.includes(p.id)
    );
    const effectiveProps =
      initialProps.length > 0
        ? initialProps
        : DEFAULT_TEMPLATE_CONFIG.properties.slice(0, org.quotas.maxProperties);
    const allowedIds = new Set(effectiveProps.map((p) => p.id));

    nsMgr.ensureOrgNamespace({
      orgId: org.orgId,
      orgSlug: org.slug,
      orgName: org.name,
      planTier: org.planTier,
      initialProperties: effectiveProps,
      initialSuitesByAppId: defaultSuites,
      initialRuns: INITIAL_RUNS.filter((r) => allowedIds.has(r.appId)),
      initialRules: INITIAL_RULES,
    });
  }

  const orgMap = new Map(allOrgs.map((o) => [o.orgId, o]));
  const workspaces: WorkspaceMetricsSnapshotInput[] = nsMgr
    .getAllOrgNamespaceRecords()
    .map((ns) => ({
      namespace: ns,
      organization: orgMap.get(ns.orgId) || null,
      defaultRules: INITIAL_RULES,
    }));

  return { tenantMgr, nsMgr, workspaces };
}

function extractBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

const server = http.createServer((req, res) => {
  const startMs = Date.now();
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  if (pathname === '/healthz' || pathname === '/api/v1/exporter/status') {
    const { workspaces } = loadLiveWorkspaceSnapshots();
    const status: ExporterProcessHeartbeat & {
      workspacesTracked: number;
      namespaces: string[];
      scrapeEndpoint: string;
    } = {
      pid: process.pid,
      exporterPort: EXPORTER_PORT,
      startedAt,
      uptimeSeconds: Math.floor(process.uptime()),
      scrapeCount,
      lastScrapeAt,
      lastScrapeDurationMs,
      mode: process.send ? 'child-process-daemon' : 'standalone-process',
      healthy: true,
      workspacesTracked: workspaces.length,
      namespaces: workspaces.map(
        (w) => w.namespace.namespaceUrn || `urn:release-gate:workspace:${w.namespace.orgSlug}:${w.namespace.orgId}`
      ),
      scrapeEndpoint: `http://localhost:${EXPORTER_PORT}/metrics`,
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, exporter: status }, null, 2));
    return;
  }

  if (pathname === '/metrics' || pathname.startsWith('/metrics/')) {
    // Optional optional bearer auth check if METRICS_EXPORTER_BEARER_TOKEN is configured
    const configuredScraperSecret = process.env.METRICS_EXPORTER_BEARER_TOKEN;
    const token = extractBearerToken(req);

    const { tenantMgr, workspaces } = loadLiveWorkspaceSnapshots();

    // If caller passes an org-scoped API key (akg_live_...), strictly scope scrape to that workspace namespace
    let apiKeyBoundOrgId: string | null = null;
    if (token && token.startsWith('akg_live_')) {
      const resolvedKey = tenantMgr.resolveApiKeyContext(token);
      if (!resolvedKey) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid or revoked workspace API key for metrics scrape' }));
        return;
      }
      apiKeyBoundOrgId = resolvedKey.org.orgId;
    } else if (configuredScraperSecret && token !== configuredScraperSecret) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Unauthorized metrics scrape request' }));
      return;
    }

    const pathWorkspaceId =
      pathname.startsWith('/metrics/') && pathname.length > '/metrics/'.length
        ? decodeURIComponent(pathname.slice('/metrics/'.length)).trim()
        : null;
    const headerWorkspaceId =
      typeof req.headers['x-workspace-id'] === 'string'
        ? req.headers['x-workspace-id'].trim()
        : typeof req.headers['x-org-id'] === 'string'
        ? req.headers['x-org-id'].trim()
        : null;
    const queryWorkspaceId =
      parsedUrl.searchParams.get('workspace') ||
      parsedUrl.searchParams.get('orgId') ||
      null;

    // API key workspace binding takes precedence to prevent cross-workspace scraping
    const effectiveWorkspaceFilter =
      apiKeyBoundOrgId || pathWorkspaceId || headerWorkspaceId || queryWorkspaceId || null;

    if (
      apiKeyBoundOrgId &&
      pathWorkspaceId &&
      pathWorkspaceId.toLowerCase() !== apiKeyBoundOrgId.toLowerCase()
    ) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: `Workspace API key is strictly bound to namespace "${apiKeyBoundOrgId}" and cannot scrape "${pathWorkspaceId}".`,
        })
      );
      return;
    }

    const acceptsOpenMetrics =
      typeof req.headers.accept === 'string' &&
      req.headers.accept.includes('application/openmetrics-text');

    scrapeCount += 1;
    lastScrapeAt = new Date().toISOString();

    const payload = buildPrometheusMetricsPayload({
      workspaces,
      workspaceFilter: effectiveWorkspaceFilter,
      openMetricsEOF: acceptsOpenMetrics,
      exporterHeartbeat: {
        pid: process.pid,
        exporterPort: EXPORTER_PORT,
        startedAt,
        uptimeSeconds: Math.floor(process.uptime()),
        scrapeCount,
        lastScrapeAt,
        lastScrapeDurationMs,
        mode: process.send ? 'child-process-daemon' : 'standalone-process',
        healthy: true,
      },
    });

    lastScrapeDurationMs = Date.now() - startMs;

    res.writeHead(200, {
      'Content-Type': acceptsOpenMetrics ? OPENMETRICS_CONTENT_TYPE : PROMETHEUS_CONTENT_TYPE,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Release-Gate-Namespace-Scope': effectiveWorkspaceFilter || 'all_workspaces',
    });
    res.end(payload);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      error: 'Not Found',
      endpoints: ['/metrics', '/metrics/:workspaceId', '/healthz', '/api/v1/exporter/status'],
    })
  );
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`[metrics-exporter] Port ${EXPORTER_PORT} already in use; standing by.`);
    process.exit(0);
  }
  console.error('[metrics-exporter] Server error:', err.message);
});

server.listen(EXPORTER_PORT, EXPORTER_HOST, () => {
  if (process.send) {
    process.send({
      type: 'METRICS_EXPORTER_READY',
      pid: process.pid,
      port: EXPORTER_PORT,
      host: EXPORTER_HOST,
      startedAt,
    });
  }
  console.log(
    `[metrics-exporter] Prometheus & OpenMetrics Exporter listening on http://${EXPORTER_HOST}:${EXPORTER_PORT}/metrics (PID ${process.pid})`
  );
});
