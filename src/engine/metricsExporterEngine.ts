/**
 * Production Prometheus & OpenMetrics Exporter Engine (Grafana-Compatible)
 *
 * Responsibilities:
 * 1. Collects real-time telemetry across absolute workspace namespaces
 *    (`urn:release-gate:workspace:<orgSlug>:<orgId>`).
 * 2. Enforces strict tenant namespace isolation when scraping a specific
 *    workspace (`workspaceFilter` or org-scoped API key), guaranteeing zero
 *    cross-workspace metric leakage.
 * 3. Emits RFC-compliant Prometheus text format (`text/plain; version=0.0.4; charset=utf-8`)
 *    and OpenMetrics format (`application/openmetrics-text; version=1.0.0; charset=utf-8`)
 *    with gauges, counters, and latency histograms (`_bucket`, `_sum`, `_count`)
 *    ready for `histogram_quantile()` in Grafana / Prometheus / VictoriaMetrics.
 * 4. Pure engine with zero UI visualization coupling.
 */

import {
  DEFAULT_TEMPLATE_CONFIG,
  type TemplateConfig,
  type TestCaseDefinition,
} from '../config/template.config';
import {
  buildConsumptionBankStatement,
  buildWorkspaceConsumptionReport,
} from './consumptionTrackerEngine';
import type { OrgIndependentNamespaceRecord } from './orgNamespaceEngine';
import type { SaaSOrganization } from './saasTenantEngine';
import type { AcceptedRule, AppConfig, RunRecord } from './types';
import { computePropertyGateSummary } from './workbenchModel';

export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';
export const OPENMETRICS_CONTENT_TYPE =
  'application/openmetrics-text; version=1.0.0; charset=utf-8';

export const LATENCY_HISTOGRAM_BUCKETS_MS = [50, 100, 200, 400, 800, 1500, 3000] as const;

export interface ExporterProcessHeartbeat {
  pid: number;
  exporterPort: number;
  startedAt: string;
  uptimeSeconds: number;
  scrapeCount: number;
  lastScrapeAt: string | null;
  lastScrapeDurationMs: number;
  mode: 'child-process-daemon' | 'standalone-process' | 'embedded-endpoint';
  healthy: boolean;
}

export interface WorkspaceMetricsSnapshotInput {
  namespace: OrgIndependentNamespaceRecord;
  organization?: SaaSOrganization | null;
  defaultRules?: AcceptedRule[];
}

export interface BuildPrometheusMetricsOptions {
  workspaces: WorkspaceMetricsSnapshotInput[];
  /** Optional filter by orgId or orgSlug for strict single-workspace namespace scraping */
  workspaceFilter?: string | null;
  exporterHeartbeat?: Partial<ExporterProcessHeartbeat>;
  openMetricsEOF?: boolean;
  nowMs?: number;
}

/**
 * Formats an absolute workspace namespace URN (`urn:release-gate:workspace:<slug>:<orgId>`).
 */
export function formatWorkspaceNamespaceUrn(orgId: string, orgSlug?: string): string {
  const cleanId = String(orgId || 'org-default').trim();
  const cleanSlug = String(orgSlug || cleanId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  return `urn:release-gate:workspace:${cleanSlug}:${cleanId}`;
}

/**
 * Escapes Prometheus label values according to the Prometheus exposition specification.
 */
export function escapePrometheusLabelValue(raw: string | number | boolean | undefined | null): string {
  return String(raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

export function formatPrometheusLabels(
  labels: Record<string, string | number | boolean | undefined | null>
): string {
  const entries = Object.entries(labels).filter(
    ([, val]) => val !== undefined && val !== null && String(val) !== ''
  );
  if (entries.length === 0) return '';
  const body = entries
    .map(([k, v]) => `${k}="${escapePrometheusLabelValue(v)}"`)
    .join(',');
  return `{${body}}`;
}

function formatMetricSample(
  name: string,
  labels: Record<string, string | number | boolean | undefined | null>,
  value: number,
  timestampMs?: number
): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const labelStr = formatPrometheusLabels(labels);
  return timestampMs
    ? `${name}${labelStr} ${safeVal} ${Math.floor(timestampMs)}`
    : `${name}${labelStr} ${safeVal}`;
}

/**
 * Filters workspace inputs by `workspaceFilter` (matches `orgId`, `orgSlug`, or full `namespaceUrn`).
 */
export function filterWorkspacesByNamespace(
  workspaces: WorkspaceMetricsSnapshotInput[],
  workspaceFilter?: string | null
): WorkspaceMetricsSnapshotInput[] {
  const rawFilter = String(workspaceFilter || '').trim().toLowerCase();
  if (!rawFilter || rawFilter === 'all' || rawFilter === '*') {
    return workspaces;
  }
  return workspaces.filter(({ namespace, organization }) => {
    const orgId = (namespace.orgId || organization?.orgId || '').toLowerCase();
    const orgSlug = (namespace.orgSlug || organization?.slug || '').toLowerCase();
    const urn = formatWorkspaceNamespaceUrn(
      namespace.orgId,
      namespace.orgSlug || organization?.slug
    ).toLowerCase();
    return orgId === rawFilter || orgSlug === rawFilter || urn === rawFilter;
  });
}

/**
 * Generates a complete Prometheus / OpenMetrics scrape payload across one or more
 * isolated workspace namespaces. Ready for direct scraping by Prometheus & Grafana.
 */
export function buildPrometheusMetricsPayload(
  options: BuildPrometheusMetricsOptions
): string {
  const startHr = Date.now();
  const targetWorkspaces = filterWorkspacesByNamespace(
    options.workspaces,
    options.workspaceFilter
  );

  const lines: string[] = [];
  const emitHeader = (
    name: string,
    type: 'gauge' | 'counter' | 'histogram',
    help: string
  ) => {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} ${type}`);
  };

  // 1. Exporter Process & Build Metadata
  emitHeader(
    'release_gate_exporter_build_info',
    'gauge',
    'Release Gate Prometheus metrics exporter build and runtime metadata.'
  );
  lines.push(
    formatMetricSample(
      'release_gate_exporter_build_info',
      {
        version: '2.5.0',
        exporter_mode: options.exporterHeartbeat?.mode || 'child-process-daemon',
        node_version: typeof process !== 'undefined' ? process.version : 'browser',
        namespace_scope: options.workspaceFilter || 'all_workspaces',
      },
      1
    )
  );

  emitHeader(
    'release_gate_exporter_up',
    'gauge',
    'Whether the Release Gate metrics exporter process is healthy and serving scrapes (1 = up, 0 = down).'
  );
  lines.push(
    formatMetricSample(
      'release_gate_exporter_up',
      {
        exporter_port: options.exporterHeartbeat?.exporterPort || 9464,
        pid: options.exporterHeartbeat?.pid || (typeof process !== 'undefined' ? process.pid : 1),
      },
      options.exporterHeartbeat?.healthy === false ? 0 : 1
    )
  );

  emitHeader(
    'release_gate_exporter_workspaces_scraped_total',
    'gauge',
    'Number of isolated workspace namespaces included in the current Prometheus scrape.'
  );
  lines.push(
    formatMetricSample(
      'release_gate_exporter_workspaces_scraped_total',
      {
        namespace_scope: options.workspaceFilter || 'all_workspaces',
      },
      targetWorkspaces.length
    )
  );

  // Process memory & uptime gauges
  const mem =
    typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
      ? process.memoryUsage()
      : { rss: 0, heapUsed: 0, heapTotal: 0 };
  const uptimeSec =
    options.exporterHeartbeat?.uptimeSeconds ??
    (typeof process !== 'undefined' && typeof process.uptime === 'function'
      ? Math.floor(process.uptime())
      : 0);

  emitHeader(
    'release_gate_process_resident_memory_bytes',
    'gauge',
    'Resident memory size in bytes of the metrics exporter process.'
  );
  lines.push(formatMetricSample('release_gate_process_resident_memory_bytes', {}, mem.rss));

  emitHeader(
    'release_gate_process_heap_used_bytes',
    'gauge',
    'V8 heap used in bytes by the metrics exporter process.'
  );
  lines.push(formatMetricSample('release_gate_process_heap_used_bytes', {}, mem.heapUsed));

  emitHeader(
    'release_gate_process_uptime_seconds',
    'gauge',
    'Uptime in seconds of the metrics exporter process.'
  );
  lines.push(formatMetricSample('release_gate_process_uptime_seconds', {}, uptimeSec));

  // 2. Workspace Namespace Info & Capacity Quotas
  const infoSamples: string[] = [];
  const quotaUsedSamples: string[] = [];
  const quotaLimitSamples: string[] = [];
  const quotaRatioSamples: string[] = [];
  const blockedActionsSamples: string[] = [];

  // 3. Bank Statement & 4-Layer Consumption Metrics
  const creditsOpeningSamples: string[] = [];
  const creditsDebitedSamples: string[] = [];
  const creditsWaivedSamples: string[] = [];
  const creditsClosingSamples: string[] = [];
  const costGateUsdSavedSamples: string[] = [];
  const ledgerReconciledSamples: string[] = [];
  const layerCreditsSamples: string[] = [];
  const layerEventsSamples: string[] = [];

  // 4. Site Release Gate Verdicts & 3-Dim Diff Counts
  const siteVerdictSamples: string[] = [];
  const siteChecksTotalSamples: string[] = [];
  const siteChecksPassedSamples: string[] = [];
  const siteChecksFailedSamples: string[] = [];
  const siteDiffsActiveSamples: string[] = [];

  // 5. Run Latency Gauges & Histograms
  const runLatencyP95Samples: string[] = [];
  const runLatencyAvgSamples: string[] = [];
  const runPassRatioSamples: string[] = [];
  const latencyHistogramSamples: string[] = [];
  const visualPixelDiffSamples: string[] = [];

  for (const item of targetWorkspaces) {
    const ns = item.namespace;
    const org = item.organization;
    const workspaceId = ns.orgId;
    const workspaceSlug = ns.orgSlug || org?.slug || ns.orgId;
    const workspaceName = ns.orgName || org?.name || workspaceSlug;
    const planTier = ns.planTier || org?.planTier || 'PRO';
    const namespaceUrn = formatWorkspaceNamespaceUrn(workspaceId, workspaceSlug);

    const wsLabels = {
      workspace_id: workspaceId,
      workspace_slug: workspaceSlug,
      workspace_namespace: namespaceUrn,
      plan_tier: planTier,
    };

    infoSamples.push(
      formatMetricSample(
        'release_gate_workspace_info',
        {
          ...wsLabels,
          workspace_name: workspaceName,
        },
        1
      )
    );

    const quotaResources: Array<{
      resource: string;
      used: number;
      limit: number;
    }> = [
      {
        resource: 'properties',
        used: ns.properties?.length ?? ns.usage.propertiesCount,
        limit: ns.limits.maxProperties,
      },
      {
        resource: 'daily_runs',
        used: ns.usage.runsUsedToday,
        limit: ns.limits.maxDailyRuns,
      },
      {
        resource: 'monthly_ai_evaluations',
        used: ns.usage.aiEvaluationsUsedMonth,
        limit: ns.limits.maxMonthlyAiEvaluations,
      },
      {
        resource: 'api_keys',
        used: ns.usage.apiKeysCount,
        limit: ns.limits.maxApiKeys,
      },
      {
        resource: 'members',
        used: ns.usage.membersCount,
        limit: ns.limits.maxMembers,
      },
    ];

    for (const q of quotaResources) {
      const qLabels = { ...wsLabels, resource: q.resource };
      const ratio = q.limit > 0 ? Number((q.used / q.limit).toFixed(4)) : 0;
      quotaUsedSamples.push(
        formatMetricSample('release_gate_workspace_quota_used', qLabels, q.used)
      );
      quotaLimitSamples.push(
        formatMetricSample('release_gate_workspace_quota_limit', qLabels, q.limit)
      );
      quotaRatioSamples.push(
        formatMetricSample('release_gate_workspace_quota_utilization_ratio', qLabels, ratio)
      );
    }

    blockedActionsSamples.push(
      formatMetricSample(
        'release_gate_workspace_blocked_actions_total',
        wsLabels,
        ns.usage.blockedActionsCount || 0
      )
    );

    // Build Consumption Report & Bank Statement for this workspace namespace
    const workspaceProps: AppConfig[] = Array.isArray(ns.properties) ? ns.properties : [];
    const userSummariesList = Object.values(ns.userSummaries || {});
    const consumptionInput = {
      orgId: workspaceId,
      orgName: workspaceName,
      planTier,
      currentUserId: org?.ownerId || 'usr-01-principal',
      limits: ns.limits,
      usage: ns.usage,
      properties: workspaceProps,
      userSummaries: userSummariesList,
      activityLedger: ns.activityLedger || [],
    };
    const report = buildWorkspaceConsumptionReport(consumptionInput);
    const statement = buildConsumptionBankStatement(consumptionInput);

    creditsOpeningSamples.push(
      formatMetricSample(
        'release_gate_workspace_credits_opening_total',
        wsLabels,
        statement.totalCreditsGranted
      )
    );
    creditsDebitedSamples.push(
      formatMetricSample(
        'release_gate_workspace_credits_debited_total',
        wsLabels,
        statement.totalCreditsDebited
      )
    );
    creditsWaivedSamples.push(
      formatMetricSample(
        'release_gate_workspace_credits_waived_cost_gate_total',
        wsLabels,
        statement.totalCreditsWaivedByCostGate
      )
    );
    creditsClosingSamples.push(
      formatMetricSample(
        'release_gate_workspace_credits_closing_balance',
        wsLabels,
        statement.closingBalanceCredits
      )
    );
    costGateUsdSavedSamples.push(
      formatMetricSample(
        'release_gate_workspace_cost_gate_usd_saved_total',
        wsLabels,
        statement.totalUsdSavedByCostGate
      )
    );
    ledgerReconciledSamples.push(
      formatMetricSample(
        'release_gate_workspace_ledger_reconciled',
        wsLabels,
        statement.reconciled ? 1 : 0
      )
    );

    for (const layer of report.layers) {
      const layerLabels = {
        ...wsLabels,
        layer: layer.id,
        layer_title: layer.title,
      };
      layerCreditsSamples.push(
        formatMetricSample(
          'release_gate_workspace_layer_credits_used',
          layerLabels,
          layer.creditsConsumed
        )
      );
      layerEventsSamples.push(
        formatMetricSample(
          'release_gate_workspace_layer_events_total',
          layerLabels,
          layer.used
        )
      );
    }

    // Per-Site Gate Verdicts & 3-Dim Diff Breakdown inside this Workspace Namespace
    const workspaceRuns: RunRecord[] = Array.isArray(ns.runs) ? ns.runs : [];
    const workspaceRules: AcceptedRule[] =
      ns.waivers?.acceptedRules || item.defaultRules || [];
    const workspaceCookies: string[] = ns.waivers?.acceptedCookies || [];
    const workspaceVisualTests: string[] = ns.waivers?.acceptedVisualTests || [];

    for (const prop of workspaceProps) {
      const propSuite: TestCaseDefinition[] | undefined = ns.suitesByAppId?.[prop.id];
      const templateConfig: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        properties: workspaceProps,
        ...(propSuite && propSuite.length > 0 ? { testSuite: propSuite } : {}),
      };

      const summary = computePropertyGateSummary({
        app: prop,
        runs: workspaceRuns,
        rules: workspaceRules,
        acceptedCookies: workspaceCookies,
        acceptedVisualTests: workspaceVisualTests,
        ignoreAcceptedDiffs: true,
        templateConfig,
        apps: workspaceProps,
      });

      const siteLabels = {
        ...wsLabels,
        site_id: prop.id,
        site_name: prop.name,
        canonical_host: summary.canonicalHost,
        env_candidate: summary.candidateTarget,
        env_baseline: summary.baselineTarget,
      };

      const verdictNumeric =
        summary.verdict === 'GO' ? 1 : summary.verdict === 'REVIEW' ? 0.5 : 0;
      const passedChecks = Math.max(0, summary.totalChecks - summary.failCount);

      siteVerdictSamples.push(
        formatMetricSample(
          'release_gate_site_verdict_status',
          {
            ...siteLabels,
            verdict: summary.verdict,
          },
          verdictNumeric
        )
      );
      siteChecksTotalSamples.push(
        formatMetricSample('release_gate_site_checks_total', siteLabels, summary.totalChecks)
      );
      siteChecksPassedSamples.push(
        formatMetricSample(
          'release_gate_site_checks_passed',
          siteLabels,
          passedChecks
        )
      );
      siteChecksFailedSamples.push(
        formatMetricSample(
          'release_gate_site_checks_failed',
          siteLabels,
          summary.failCount
        )
      );

      siteDiffsActiveSamples.push(
        formatMetricSample(
          'release_gate_site_diffs_active',
          { ...siteLabels, dimension: 'headers' },
          summary.headerDiffCount
        ),
        formatMetricSample(
          'release_gate_site_diffs_active',
          { ...siteLabels, dimension: 'cookies' },
          summary.cookieDiffCount
        ),
        formatMetricSample(
          'release_gate_site_diffs_active',
          { ...siteLabels, dimension: 'visual' },
          summary.visualDiffCount
        )
      );
    }

    // Per-Run Latency Gauges, Histograms & Visual Pixel Diffs inside this Workspace Namespace
    const workspacePropIds = new Set(workspaceProps.map((p) => p.id));
    const scopedRuns = workspaceRuns.filter((r) => workspacePropIds.has(r.appId));

    for (const run of scopedRuns) {
      const results = Object.values(run.results || {});
      if (results.length === 0) continue;

      const latencies = results
        .map((r) => r.durationMs)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .sort((a, b) => a - b);

      const p95 =
        latencies.length > 0
          ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
          : 0;
      const sumLatency = latencies.reduce((acc, v) => acc + v, 0);
      const avgLatency =
        latencies.length > 0 ? Number((sumLatency / latencies.length).toFixed(2)) : 0;
      const passedCount = results.filter(
        (r) => r.actualStatus >= 200 && r.actualStatus < 400
      ).length;
      const passRatio = Number((passedCount / results.length).toFixed(4));

      const runLabels = {
        ...wsLabels,
        site_id: run.appId,
        target: run.target,
        network: run.network,
        run_key: run.key,
        pop_code: run.executionPop?.popCode || 'IAD',
      };

      runLatencyP95Samples.push(
        formatMetricSample('release_gate_run_latency_p95_ms', runLabels, p95)
      );
      runLatencyAvgSamples.push(
        formatMetricSample('release_gate_run_latency_avg_ms', runLabels, avgLatency)
      );
      runPassRatioSamples.push(
        formatMetricSample('release_gate_run_pass_ratio', runLabels, passRatio)
      );

      // Prometheus Histogram buckets for Grafana histogram_quantile()
      for (const bound of LATENCY_HISTOGRAM_BUCKETS_MS) {
        const countLe = latencies.filter((v) => v <= bound).length;
        latencyHistogramSamples.push(
          formatMetricSample(
            'release_gate_run_latency_ms_bucket',
            { ...runLabels, le: String(bound) },
            countLe
          )
        );
      }
      latencyHistogramSamples.push(
        formatMetricSample(
          'release_gate_run_latency_ms_bucket',
          { ...runLabels, le: '+Inf' },
          latencies.length
        ),
        formatMetricSample('release_gate_run_latency_ms_sum', runLabels, sumLatency),
        formatMetricSample('release_gate_run_latency_ms_count', runLabels, latencies.length)
      );

      for (const res of results) {
        if (typeof res.pixelDiffPercent === 'number') {
          visualPixelDiffSamples.push(
            formatMetricSample(
              'release_gate_visual_pixel_diff_percent',
              {
                ...runLabels,
                check_id: res.id,
              },
              res.pixelDiffPercent
            )
          );
        }
      }
    }
  }

  const appendFamily = (
    name: string,
    type: 'gauge' | 'counter' | 'histogram',
    help: string,
    samples: string[]
  ) => {
    if (samples.length === 0) return;
    emitHeader(name, type, help);
    lines.push(...samples);
  };

  appendFamily(
    'release_gate_workspace_info',
    'gauge',
    'Absolute workspace namespace metadata and plan tier.',
    infoSamples
  );
  appendFamily(
    'release_gate_workspace_quota_used',
    'gauge',
    'Current quota resource usage within the isolated workspace namespace.',
    quotaUsedSamples
  );
  appendFamily(
    'release_gate_workspace_quota_limit',
    'gauge',
    'Configured plan tier quota limit within the isolated workspace namespace.',
    quotaLimitSamples
  );
  appendFamily(
    'release_gate_workspace_quota_utilization_ratio',
    'gauge',
    'Quota utilization ratio (0.0 to 1.0) per workspace resource.',
    quotaRatioSamples
  );
  appendFamily(
    'release_gate_workspace_blocked_actions_total',
    'counter',
    'Total actions blocked by hard capacity limits (HTTP 429) in this workspace namespace.',
    blockedActionsSamples
  );

  appendFamily(
    'release_gate_workspace_credits_opening_total',
    'gauge',
    'Opening plan credit allowance granted for the current billing period.',
    creditsOpeningSamples
  );
  appendFamily(
    'release_gate_workspace_credits_debited_total',
    'counter',
    'Total metered credits debited across synthetic runs and Visual AI checks.',
    creditsDebitedSamples
  );
  appendFamily(
    'release_gate_workspace_credits_waived_cost_gate_total',
    'counter',
    'Total credits waived by the 0.1% pixel-diff cost gate ($0 identical screen waiver).',
    creditsWaivedSamples
  );
  appendFamily(
    'release_gate_workspace_credits_closing_balance',
    'gauge',
    'Available closing credit balance in the workspace double-entry bank statement.',
    creditsClosingSamples
  );
  appendFamily(
    'release_gate_workspace_cost_gate_usd_saved_total',
    'counter',
    'Estimated USD saved by bypassing Bedrock Nova Lite AI evaluations via the 0.1% pixel cost gate.',
    costGateUsdSavedSamples
  );
  appendFamily(
    'release_gate_workspace_ledger_reconciled',
    'gauge',
    'Whether the workspace double-entry bank statement is 100% cryptographically reconciled (1 = reconciled).',
    ledgerReconciledSamples
  );
  appendFamily(
    'release_gate_workspace_layer_credits_used',
    'gauge',
    'Credits consumed per execution layer inside the workspace namespace.',
    layerCreditsSamples
  );
  appendFamily(
    'release_gate_workspace_layer_events_total',
    'counter',
    'Metered events recorded per execution layer inside the workspace namespace.',
    layerEventsSamples
  );

  appendFamily(
    'release_gate_site_verdict_status',
    'gauge',
    'Release readiness verdict per monitored site (1 = GO, 0.5 = REVIEW, 0 = NO-GO).',
    siteVerdictSamples
  );
  appendFamily(
    'release_gate_site_checks_total',
    'gauge',
    'Total synthetic checks configured for the site in the workspace namespace.',
    siteChecksTotalSamples
  );
  appendFamily(
    'release_gate_site_checks_passed',
    'gauge',
    'Number of passing checks for the site in the workspace namespace.',
    siteChecksPassedSamples
  );
  appendFamily(
    'release_gate_site_checks_failed',
    'gauge',
    'Number of failing checks for the site in the workspace namespace.',
    siteChecksFailedSamples
  );
  appendFamily(
    'release_gate_site_diffs_active',
    'gauge',
    'Active unaccepted differences by dimension (headers, cookies, visual) per site.',
    siteDiffsActiveSamples
  );

  appendFamily(
    'release_gate_run_latency_p95_ms',
    'gauge',
    '95th percentile HTTP response latency in milliseconds per synthetic run.',
    runLatencyP95Samples
  );
  appendFamily(
    'release_gate_run_latency_avg_ms',
    'gauge',
    'Average HTTP response latency in milliseconds per synthetic run.',
    runLatencyAvgSamples
  );
  appendFamily(
    'release_gate_run_pass_ratio',
    'gauge',
    'Ratio of passing HTTP checks (0.0 to 1.0) per synthetic run.',
    runPassRatioSamples
  );
  appendFamily(
    'release_gate_run_latency_ms',
    'histogram',
    'HTTP response latency distribution in milliseconds across synthetic checks.',
    latencyHistogramSamples
  );
  appendFamily(
    'release_gate_visual_pixel_diff_percent',
    'gauge',
    'Measured pixel difference percentage for visual regression checks.',
    visualPixelDiffSamples
  );

  const scrapeDurationSeconds = Number(((Date.now() - startHr) / 1000).toFixed(6));
  emitHeader(
    'release_gate_exporter_scrape_duration_seconds',
    'gauge',
    'Time taken in seconds to collect and serialize workspace Prometheus metrics.'
  );
  lines.push(
    formatMetricSample(
      'release_gate_exporter_scrape_duration_seconds',
      {
        namespace_scope: options.workspaceFilter || 'all_workspaces',
      },
      scrapeDurationSeconds
    )
  );

  if (options.openMetricsEOF) {
    lines.push('# EOF');
  }

  return `${lines.join('\n')}\n`;
}
