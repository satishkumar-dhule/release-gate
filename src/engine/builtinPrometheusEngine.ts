/**
 * Built-in Prometheus Collector, Time-Series Database (TSDB), & PromQL Engine
 *
 * Provides an embedded, zero-dependency Prometheus server compatible with the
 * official Grafana Prometheus Data Source HTTP API v1:
 *   - Active Scrape Collector: Periodically scrapes the Prometheus / OpenMetrics
 *     exporter (`:9464/metrics` and workspace-scoped targets), parses exposition
 *     text into timestamped samples, and stores them in a ring-buffered TSDB.
 *   - Absolute Workspace Namespace Enforcement: Every time-series retains its
 *     `workspace_id`, `workspace_slug`, and `workspace_namespace` labels. Queries
 *     authenticated with a workspace API key (`akg_live_...`) or `X-Workspace-Id`
 *     are strictly isolated to that workspace's namespace.
 *   - PromQL Instant & Range Query Evaluator (`/api/v1/query`, `/api/v1/query_range`):
 *     Supports label matchers (`=`, `!=`, `=~`, `!~`), range functions (`rate`,
 *     `irate`, `increase`, `avg_over_time`, `max_over_time`, `min_over_time`,
 *     `sum_over_time`), aggregations (`sum`, `avg`, `min`, `max`, `count`,
 *     `topk`, `bottomk` with `by (...)` / `without (...)`), `histogram_quantile`,
 *     and scalar arithmetic.
 *   - Metadata, Labels, Series, Targets, TSDB Status & Alerting Rules endpoints
 *     for seamless Grafana Explore, Dashboard variables, and Alerting integration.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  formatWorkspaceNamespaceUrn,
  type WorkspaceMetricsSnapshotInput,
} from './metricsExporterEngine';

export type PrometheusMetricType = 'counter' | 'gauge' | 'histogram' | 'summary' | 'untyped';

export interface PrometheusMetricMetadata {
  metric: string;
  type: PrometheusMetricType;
  help: string;
  unit: string;
}

export interface ParsedPrometheusSample {
  name: string;
  labels: Record<string, string>;
  value: number;
  timestampMs?: number;
}

export interface ParsedPrometheusExposition {
  metadata: Record<string, PrometheusMetricMetadata>;
  samples: ParsedPrometheusSample[];
}

export interface TSDBDataPoint {
  /** Unix timestamp in seconds (float/int per Prometheus API spec) */
  t: number;
  /** Numeric sample value */
  v: number;
}

export interface TSDBTimeSeries {
  fingerprint: string;
  metricName: string;
  labels: Record<string, string>;
  points: TSDBDataPoint[];
}

export interface PrometheusScrapeTarget {
  job: string;
  instance: string;
  scrapeUrl: string;
  workspaceId: string | 'ALL';
  workspaceNamespace: string | 'ALL';
  labels: Record<string, string>;
  health: 'up' | 'down' | 'unknown';
  lastError: string;
  lastScrape: string;
  lastScrapeDuration: number;
  lastSamplesScraped: number;
  scrapeInterval: string;
  scrapeTimeout: string;
}

export interface PrometheusAlertInstance {
  labels: Record<string, string>;
  annotations: Record<string, string>;
  state: 'firing' | 'pending' | 'inactive';
  activeAt: string;
  value: string;
}

export interface PrometheusAlertRule {
  name: string;
  query: string;
  duration: number;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  alerts: PrometheusAlertInstance[];
  health: 'ok' | 'err';
  type: 'alerting';
  lastEvaluation: string;
  evaluationTime: number;
}

export interface PromQLInstantVectorSample {
  metric: Record<string, string>;
  value: [number, string];
}

export interface PromQLRangeVectorSeries {
  metric: Record<string, string>;
  values: Array<[number, string]>;
}

export interface PromQLQueryResult {
  status: 'success' | 'error';
  data?: {
    resultType: 'vector' | 'matrix' | 'scalar';
    result: PromQLInstantVectorSample[] | PromQLRangeVectorSeries[] | [number, string];
  };
  errorType?: string;
  error?: string;
}

export interface BuiltinPrometheusConfig {
  scrapeIntervalMs: number;
  scrapeTimeoutMs: number;
  retentionSeconds: number;
  maxPointsPerSeries: number;
  storagePath?: string;
  exporterUrl: string;
}

export const DEFAULT_PROMETHEUS_CONFIG: BuiltinPrometheusConfig = {
  scrapeIntervalMs: Number(process.env.PROMETHEUS_SCRAPE_INTERVAL_MS || 15000),
  scrapeTimeoutMs: Number(process.env.PROMETHEUS_SCRAPE_TIMEOUT_MS || 5000),
  retentionSeconds: Number(process.env.PROMETHEUS_RETENTION_SECONDS || 3600), // 1h
  maxPointsPerSeries: Number(process.env.PROMETHEUS_MAX_POINTS_PER_SERIES || 48),
  exporterUrl: `http://127.0.0.1:${Number(process.env.METRICS_EXPORTER_PORT || 9464)}/metrics`,
};

/**
 * Computes a deterministic canonical fingerprint for a metric + label set.
 */
export function buildSeriesFingerprint(
  metricName: string,
  labels: Record<string, string>
): string {
  const sortedEntries = Object.entries(labels)
    .filter(([k, v]) => k !== '__name__' && v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  const labelPart = sortedEntries.map(([k, v]) => `${k}="${v}"`).join(',');
  return `${metricName}{${labelPart}}`;
}

/**
 * Unescapes a Prometheus label value (`\"`, `\\`, `\n`).
 */
function unescapeLabelValue(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/**
 * Parses a Prometheus `{k="v",k2="v2"}` label block into a key-value record.
 */
export function parsePrometheusLabelsBlock(rawLabelsBlock: string): Record<string, string> {
  const labels: Record<string, string> = {};
  const trimmed = rawLabelsBlock.trim();
  if (!trimmed) return labels;

  const regex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    labels[match[1]] = unescapeLabelValue(match[2]);
  }
  return labels;
}

/**
 * Parses standard Prometheus / OpenMetrics exposition format text into
 * structured metric metadata and numeric samples.
 */
export function parsePrometheusTextToSamples(
  expositionText: string
): ParsedPrometheusExposition {
  const metadata: Record<string, PrometheusMetricMetadata> = {};
  const samples: ParsedPrometheusSample[] = [];
  if (!expositionText || typeof expositionText !== 'string') {
    return { metadata, samples };
  }

  const lines = expositionText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('# HELP ')) {
      const rest = line.slice('# HELP '.length).trim();
      const firstSpace = rest.indexOf(' ');
      if (firstSpace > 0) {
        const metric = rest.slice(0, firstSpace).trim();
        const help = rest.slice(firstSpace + 1).trim();
        metadata[metric] = {
          metric,
          type: metadata[metric]?.type || 'untyped',
          help,
          unit: metadata[metric]?.unit || '',
        };
      }
      continue;
    }

    if (line.startsWith('# TYPE ')) {
      const rest = line.slice('# TYPE '.length).trim();
      const parts = rest.split(/\s+/);
      if (parts.length >= 2) {
        const metric = parts[0];
        const rawType = parts[1].toLowerCase();
        const type: PrometheusMetricType =
          rawType === 'counter' ||
          rawType === 'gauge' ||
          rawType === 'histogram' ||
          rawType === 'summary'
            ? rawType
            : 'untyped';
        metadata[metric] = {
          metric,
          type,
          help: metadata[metric]?.help || '',
          unit: metadata[metric]?.unit || '',
        };
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Parse metric sample: metric_name{labels} value [timestamp] OR metric_name value [timestamp]
    const braceOpen = line.indexOf('{');
    let name = '';
    let labels: Record<string, string> = {};
    let remainder = '';

    if (braceOpen > 0) {
      name = line.slice(0, braceOpen).trim();
      // Find matching closing brace outside quotes
      let inQuotes = false;
      let escaped = false;
      let braceClose = -1;
      for (let i = braceOpen + 1; i < line.length; i++) {
        const ch = line[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inQuotes = !inQuotes;
          continue;
        }
        if (ch === '}' && !inQuotes) {
          braceClose = i;
          break;
        }
      }
      if (braceClose === -1) continue;
      labels = parsePrometheusLabelsBlock(line.slice(braceOpen + 1, braceClose));
      remainder = line.slice(braceClose + 1).trim();
    } else {
      const firstSpace = line.search(/\s/);
      if (firstSpace === -1) continue;
      name = line.slice(0, firstSpace).trim();
      remainder = line.slice(firstSpace + 1).trim();
    }

    if (!name) continue;
    const valueTokens = remainder.split(/\s+/);
    if (valueTokens.length === 0) continue;

    const rawVal = valueTokens[0];
    const value =
      rawVal === '+Inf' || rawVal === 'Inf'
        ? Number.POSITIVE_INFINITY
        : rawVal === '-Inf'
          ? Number.NEGATIVE_INFINITY
          : rawVal === 'NaN'
            ? Number.NaN
            : Number(rawVal);

    if (!Number.isFinite(value)) continue;

    let timestampMs: number | undefined;
    if (valueTokens.length >= 2) {
      const parsedTs = Number(valueTokens[1]);
      if (Number.isFinite(parsedTs) && parsedTs > 0) {
        timestampMs = parsedTs < 1e11 ? Math.round(parsedTs * 1000) : Math.round(parsedTs);
      }
    }

    samples.push({
      name,
      labels,
      value,
      timestampMs,
    });
  }

  return { metadata, samples };
}

export interface PromQLLabelMatcher {
  label: string;
  op: '=' | '!=' | '=~' | '!~';
  value: string;
}

export interface ParsedVectorSelector {
  metricName: string;
  matchers: PromQLLabelMatcher[];
  rangeSeconds: number | null;
}

/**
 * Parses a duration token like `15s`, `5m`, `1h`, `1d` into seconds.
 */
export function parsePromQLDurationSeconds(raw: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/.exec(raw.trim());
  if (!match) return 60;
  const num = Number(match[1]);
  const unit = match[2];
  switch (unit) {
    case 'ms':
      return num / 1000;
    case 's':
      return num;
    case 'm':
      return num * 60;
    case 'h':
      return num * 3600;
    case 'd':
      return num * 86400;
    case 'w':
      return num * 604800;
    default:
      return num;
  }
}

/**
 * Parses a PromQL vector selector like:
 *   `release_gate_workspace_quota_used{workspace_id="org-global-edge",resource=~"daily_runs|properties"}[5m]`
 *   or `{__name__=~"release_gate_.*",workspace_id="org-global-edge"}`
 */
export function parsePromQLSelector(rawExpr: string): ParsedVectorSelector {
  let expr = rawExpr.trim();
  let rangeSeconds: number | null = null;

  const rangeMatch = /\[([0-9]+(?:\.[0-9]+)?(?:ms|s|m|h|d|w))\]\s*$/.exec(expr);
  if (rangeMatch) {
    rangeSeconds = parsePromQLDurationSeconds(rangeMatch[1]);
    expr = expr.slice(0, rangeMatch.index).trim();
  }

  const braceOpen = expr.indexOf('{');
  const braceClose = expr.lastIndexOf('}');
  let metricName = '';
  const matchers: PromQLLabelMatcher[] = [];

  if (braceOpen !== -1 && braceClose > braceOpen) {
    metricName = expr.slice(0, braceOpen).trim();
    const inside = expr.slice(braceOpen + 1, braceClose).trim();
    const matcherRegex =
      /([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*"((?:[^"\\]|\\.)*)"/g;
    let m: RegExpExecArray | null;
    while ((m = matcherRegex.exec(inside)) !== null) {
      const label = m[1];
      const op = m[2] as PromQLLabelMatcher['op'];
      const val = unescapeLabelValue(m[3]);
      if (label === '__name__' && op === '=' && !metricName) {
        metricName = val;
      } else {
        matchers.push({ label, op, value: val });
      }
    }
  } else {
    metricName = expr.trim();
  }

  return { metricName, matchers, rangeSeconds };
}

/**
 * Checks whether a time-series matches a parsed selector and optional workspace namespace filter.
 */
export function matchesPromQLSelector(
  series: TSDBTimeSeries,
  selector: ParsedVectorSelector,
  workspaceFilter?: string | null
): boolean {
  if (selector.metricName && series.metricName !== selector.metricName) {
    return false;
  }

  // Enforce strict workspace namespace isolation when a workspace filter is active
  if (workspaceFilter && workspaceFilter.trim()) {
    const cleanFilter = workspaceFilter.trim().toLowerCase();
    const wsId = (series.labels.workspace_id || '').toLowerCase();
    const wsSlug = (series.labels.workspace_slug || '').toLowerCase();
    const wsUrn = (series.labels.workspace_namespace || '').toLowerCase();
    const nsScope = (series.labels.namespace_scope || '').toLowerCase();

    const matchesWorkspace =
      wsId === cleanFilter ||
      wsSlug === cleanFilter ||
      wsUrn === cleanFilter ||
      nsScope === cleanFilter;
    if (!matchesWorkspace) {
      return false;
    }
  }

  for (const matcher of selector.matchers) {
    const actual =
      matcher.label === '__name__'
        ? series.metricName
        : series.labels[matcher.label] ?? '';

    if (matcher.op === '=') {
      if (actual !== matcher.value) return false;
    } else if (matcher.op === '!=') {
      if (actual === matcher.value) return false;
    } else if (matcher.op === '=~') {
      try {
        const re = new RegExp(`^(?:${matcher.value})$`);
        if (!re.test(actual)) return false;
      } catch {
        if (actual !== matcher.value) return false;
      }
    } else if (matcher.op === '!~') {
      try {
        const re = new RegExp(`^(?:${matcher.value})$`);
        if (re.test(actual)) return false;
      } catch {
        if (actual === matcher.value) return false;
      }
    }
  }

  return true;
}

/**
 * Built-in Prometheus TSDB + Scrape Collector + PromQL Engine
 */
export class BuiltinPrometheusCollector {
  private readonly config: BuiltinPrometheusConfig;
  private readonly seriesMap = new Map<string, TSDBTimeSeries>();
  private readonly metadataMap = new Map<string, PrometheusMetricMetadata>();
  private readonly targetsMap = new Map<string, PrometheusScrapeTarget>();
  private scrapeCount = 0;
  private lastScrapeAt: string | null = null;
  private lastScrapeDurationMs = 0;
  private readonly startedAt = new Date().toISOString();

  constructor(config?: Partial<BuiltinPrometheusConfig>) {
    this.config = {
      ...DEFAULT_PROMETHEUS_CONFIG,
      ...config,
    };
    this.loadFromDisk();
  }

  public getConfig(): BuiltinPrometheusConfig {
    return { ...this.config };
  }

  public getStats(): {
    scrapeCount: number;
    lastScrapeAt: string | null;
    lastScrapeDurationMs: number;
    startedAt: string;
    numSeries: number;
    numSamples: number;
    numMetrics: number;
    minTimeSec: number | null;
    maxTimeSec: number | null;
  } {
    let numSamples = 0;
    let minTimeSec: number | null = null;
    let maxTimeSec: number | null = null;

    for (const s of this.seriesMap.values()) {
      numSamples += s.points.length;
      if (s.points.length > 0) {
        const first = s.points[0].t;
        const last = s.points[s.points.length - 1].t;
        if (minTimeSec === null || first < minTimeSec) minTimeSec = first;
        if (maxTimeSec === null || last > maxTimeSec) maxTimeSec = last;
      }
    }

    return {
      scrapeCount: this.scrapeCount,
      lastScrapeAt: this.lastScrapeAt,
      lastScrapeDurationMs: this.lastScrapeDurationMs,
      startedAt: this.startedAt,
      numSeries: this.seriesMap.size,
      numSamples,
      numMetrics: this.metadataMap.size,
      minTimeSec,
      maxTimeSec,
    };
  }

  /**
   * Ingests a raw Prometheus exposition payload into the built-in TSDB at `timestampMs`.
   */
  public ingestExpositionText(
    expositionText: string,
    options?: {
      timestampMs?: number;
      job?: string;
      instance?: string;
      scrapeUrl?: string;
      scrapeDurationMs?: number;
      workspaces?: WorkspaceMetricsSnapshotInput[];
    }
  ): { samplesIngested: number; seriesTotal: number } {
    const nowMs = options?.timestampMs ?? Date.now();
    const nowSec = Number((nowMs / 1000).toFixed(3));
    const job = options?.job || 'release-gate-exporter';
    const instance = options?.instance || '127.0.0.1:9464';
    const scrapeUrl = options?.scrapeUrl || this.config.exporterUrl;
    const durationSec = Number(((options?.scrapeDurationMs ?? 2) / 1000).toFixed(4));

    const parsed = parsePrometheusTextToSamples(expositionText);
    for (const [k, meta] of Object.entries(parsed.metadata)) {
      this.metadataMap.set(k, meta);
    }

    const cutoffSec = nowSec - this.config.retentionSeconds;
    let samplesIngested = 0;

    for (const sample of parsed.samples) {
      const sampleSec = sample.timestampMs
        ? Number((sample.timestampMs / 1000).toFixed(3))
        : nowSec;
      const enrichedLabels: Record<string, string> = {
        job,
        instance,
        ...sample.labels,
      };
      const fp = buildSeriesFingerprint(sample.name, enrichedLabels);
      let series = this.seriesMap.get(fp);
      if (!series) {
        series = {
          fingerprint: fp,
          metricName: sample.name,
          labels: enrichedLabels,
          points: [],
        };
        this.seriesMap.set(fp, series);
      }

      // Deduplicate or append sample point in chronological order
      const lastPoint = series.points[series.points.length - 1];
      if (lastPoint && Math.abs(lastPoint.t - sampleSec) < 0.001) {
        lastPoint.v = sample.value;
      } else {
        series.points.push({ t: sampleSec, v: sample.value });
      }

      // Enforce retention window and max points per series
      while (series.points.length > 0 && series.points[0].t < cutoffSec) {
        series.points.shift();
      }
      if (series.points.length > this.config.maxPointsPerSeries) {
        series.points.splice(0, series.points.length - this.config.maxPointsPerSeries);
      }
      samplesIngested++;
    }

    // Also record standard Prometheus synthetic scrape metrics (`up`, `scrape_duration_seconds`, `scrape_samples_scraped`)
    this.appendInternalSample('up', { job, instance }, 1, nowSec);
    this.appendInternalSample(
      'scrape_duration_seconds',
      { job, instance },
      durationSec,
      nowSec
    );
    this.appendInternalSample(
      'scrape_samples_scraped',
      { job, instance },
      samplesIngested,
      nowSec
    );

    this.scrapeCount++;
    this.lastScrapeAt = new Date(nowMs).toISOString();
    this.lastScrapeDurationMs = options?.scrapeDurationMs ?? 2;

    // Update active scrape target table (global exporter + per-workspace namespace targets)
    this.targetsMap.set(`${job}:${instance}`, {
      job,
      instance,
      scrapeUrl,
      workspaceId: 'ALL',
      workspaceNamespace: 'ALL',
      labels: { job, instance },
      health: 'up',
      lastError: '',
      lastScrape: this.lastScrapeAt,
      lastScrapeDuration: durationSec,
      lastSamplesScraped: samplesIngested,
      scrapeInterval: `${Math.round(this.config.scrapeIntervalMs / 1000)}s`,
      scrapeTimeout: `${Math.round(this.config.scrapeTimeoutMs / 1000)}s`,
    });

    if (Array.isArray(options?.workspaces)) {
      for (const ws of options.workspaces) {
        const orgId = ws.namespace.orgId;
        const orgSlug = ws.organization?.slug || ws.namespace.orgSlug || orgId;
        const nsUrn =
          ws.namespace.namespaceUrn || formatWorkspaceNamespaceUrn(orgId, orgSlug);
        const wsJob = `release-gate-workspace`;
        const wsInstance = `${instance}/${orgId}`;
        const wsSamplesCount = parsed.samples.filter(
          (s) => s.labels.workspace_id === orgId
        ).length;
        this.targetsMap.set(`${wsJob}:${orgId}`, {
          job: wsJob,
          instance: wsInstance,
          scrapeUrl: `${scrapeUrl.replace(/\/metrics$/, '')}/metrics/${encodeURIComponent(orgId)}`,
          workspaceId: orgId,
          workspaceNamespace: nsUrn,
          labels: {
            job: wsJob,
            instance: wsInstance,
            workspace_id: orgId,
            workspace_slug: orgSlug,
            workspace_namespace: nsUrn,
          },
          health: 'up',
          lastError: '',
          lastScrape: this.lastScrapeAt,
          lastScrapeDuration: durationSec,
          lastSamplesScraped: wsSamplesCount,
          scrapeInterval: `${Math.round(this.config.scrapeIntervalMs / 1000)}s`,
          scrapeTimeout: `${Math.round(this.config.scrapeTimeoutMs / 1000)}s`,
        });
      }
    }

    this.saveToDisk();
    return {
      samplesIngested,
      seriesTotal: this.seriesMap.size,
    };
  }

  private appendInternalSample(
    name: string,
    labels: Record<string, string>,
    value: number,
    timestampSec: number
  ): void {
    const fp = buildSeriesFingerprint(name, labels);
    let series = this.seriesMap.get(fp);
    if (!series) {
      series = {
        fingerprint: fp,
        metricName: name,
        labels,
        points: [],
      };
      this.seriesMap.set(fp, series);
    }
    const last = series.points[series.points.length - 1];
    if (last && Math.abs(last.t - timestampSec) < 0.001) {
      last.v = value;
    } else {
      series.points.push({ t: timestampSec, v: value });
    }
    if (series.points.length > this.config.maxPointsPerSeries) {
      series.points.splice(0, series.points.length - this.config.maxPointsPerSeries);
    }
  }

  /**
   * Evaluates a PromQL instant query at `evalTimeSec` (defaults to current time).
   * Respects `workspaceFilter` for strict workspace namespace isolation.
   */
  public queryInstant(
    rawQuery: string,
    evalTimeSec?: number,
    workspaceFilter?: string | null
  ): PromQLQueryResult {
    const query = (rawQuery || '').trim();
    if (!query) {
      return {
        status: 'error',
        errorType: 'bad_data',
        error: 'PromQL query parameter "query" must not be empty',
      };
    }

    const nowSec =
      typeof evalTimeSec === 'number' && Number.isFinite(evalTimeSec)
        ? evalTimeSec
        : Number((Date.now() / 1000).toFixed(3));

    try {
      // Check numeric scalar literal
      if (/^-?\d+(?:\.\d+)?$/.test(query)) {
        return {
          status: 'success',
          data: {
            resultType: 'scalar',
            result: [nowSec, String(Number(query))],
          },
        };
      }

      const samples = this.evaluateVectorExpression(query, nowSec, workspaceFilter);
      return {
        status: 'success',
        data: {
          resultType: 'vector',
          result: samples,
        },
      };
    } catch (err) {
      return {
        status: 'error',
        errorType: 'execution',
        error: err instanceof Error ? err.message : 'PromQL evaluation error',
      };
    }
  }

  /**
   * Evaluates a PromQL range query across `[startSec, endSec]` at `stepSec` intervals
   * for Grafana time-series panels.
   */
  public queryRange(params: {
    query: string;
    startSec: number;
    endSec: number;
    stepSec: number;
    workspaceFilter?: string | null;
  }): PromQLQueryResult {
    const { query, startSec, endSec, stepSec, workspaceFilter } = params;
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) {
      return {
        status: 'error',
        errorType: 'bad_data',
        error: 'PromQL query parameter "query" must not be empty',
      };
    }

    const safeStep = Math.max(1, Number.isFinite(stepSec) && stepSec > 0 ? stepSec : 15);
    const safeStart = Number.isFinite(startSec) ? startSec : Math.floor(Date.now() / 1000) - 900;
    const safeEnd = Number.isFinite(endSec) && endSec >= safeStart ? endSec : safeStart + 900;

    // Cap maximum steps to 1,000 points per Prometheus specification
    const maxSteps = 1000;
    const actualStep =
      (safeEnd - safeStart) / safeStep > maxSteps
        ? Math.ceil((safeEnd - safeStart) / maxSteps)
        : safeStep;

    const matrixMap = new Map<string, PromQLRangeVectorSeries>();

    for (let t = safeStart; t <= safeEnd; t += actualStep) {
      const evalSec = Number(t.toFixed(3));
      const vectorSamples = this.evaluateVectorExpression(
        cleanQuery,
        evalSec,
        workspaceFilter
      );
      for (const sample of vectorSamples) {
        const name = sample.metric.__name__ || 'result';
        const fp = buildSeriesFingerprint(name, sample.metric);
        let series = matrixMap.get(fp);
        if (!series) {
          series = {
            metric: sample.metric,
            values: [],
          };
          matrixMap.set(fp, series);
        }
        series.values.push(sample.value);
      }
    }

    return {
      status: 'success',
      data: {
        resultType: 'matrix',
        result: Array.from(matrixMap.values()),
      },
    };
  }

  /**
   * Core recursive PromQL vector expression evaluator.
   * Supports:
   *   - `histogram_quantile(phi, vectorExpr)`
   *   - `sum|avg|min|max|count|topk|bottomk [by (l1,l2) | without (l1,l2)] (vectorExpr)`
   *   - `rate|irate|increase|avg_over_time|max_over_time|min_over_time|sum_over_time (selector[range])`
   *   - Scalar binary arithmetic (`expr * 100`, `expr / 1024`)
   *   - Direct vector selectors (`metric{label="val"}`)
   */
  private evaluateVectorExpression(
    rawExpr: string,
    evalTimeSec: number,
    workspaceFilter?: string | null
  ): PromQLInstantVectorSample[] {
    const expr = rawExpr.trim();

    // 1. histogram_quantile(phi, innerExpr)
    const histMatch = /^histogram_quantile\(\s*([0-9.]+)\s*,\s*(.+)\)\s*$/i.exec(expr);
    if (histMatch) {
      const phi = Number(histMatch[1]);
      const innerExpr = histMatch[2].trim();
      const bucketSamples = this.evaluateVectorExpression(
        innerExpr,
        evalTimeSec,
        workspaceFilter
      );
      return this.computeHistogramQuantile(phi, bucketSamples, evalTimeSec);
    }

    // 2. Aggregations: sum|avg|min|max|count|topk|bottomk with optional by (...) / without (...)
    const aggPrefixMatch =
      /^(sum|avg|min|max|count|topk|bottomk)\s*(?:(by|without)\s*\(([^)]*)\)\s*)?\((.+?)\)(?:\s*(by|without)\s*\(([^)]*)\))?\s*$/i.exec(
        expr
      );
    if (aggPrefixMatch) {
      const op = aggPrefixMatch[1].toLowerCase();
      const clauseKind = (aggPrefixMatch[2] || aggPrefixMatch[5] || '').toLowerCase() as
        | 'by'
        | 'without'
        | '';
      const clauseLabelsRaw = aggPrefixMatch[3] || aggPrefixMatch[6] || '';
      const clauseLabels = clauseLabelsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      let innerExpr = aggPrefixMatch[4].trim();
      let kParam = 5;

      if (op === 'topk' || op === 'bottomk') {
        const commaIdx = innerExpr.indexOf(',');
        if (commaIdx > 0) {
          kParam = Math.max(1, Number(innerExpr.slice(0, commaIdx).trim()) || 5);
          innerExpr = innerExpr.slice(commaIdx + 1).trim();
        }
      }

      const innerSamples = this.evaluateVectorExpression(
        innerExpr,
        evalTimeSec,
        workspaceFilter
      );
      return this.computeAggregation(
        op,
        innerSamples,
        clauseKind,
        clauseLabels,
        kParam,
        evalTimeSec
      );
    }

    // 3. Range vector functions: rate, irate, increase, avg_over_time, max_over_time, min_over_time, sum_over_time
    const rangeFnMatch =
      /^(rate|irate|increase|avg_over_time|max_over_time|min_over_time|sum_over_time)\s*\((.+)\)\s*$/i.exec(
        expr
      );
    if (rangeFnMatch) {
      const fn = rangeFnMatch[1].toLowerCase();
      const selector = parsePromQLSelector(rangeFnMatch[2].trim());
      return this.evaluateRangeFunction(fn, selector, evalTimeSec, workspaceFilter);
    }

    // 4. Simple scalar arithmetic at top level: `expr * 100` or `100 * expr`
    const scalarRightMatch = /^(.+?)\s*(\*|\/|\+|-)\s*(-?\d+(?:\.\d+)?)$/.exec(expr);
    if (
      scalarRightMatch &&
      !scalarRightMatch[1].endsWith('=') &&
      this.hasBalancedParensAndBraces(scalarRightMatch[1])
    ) {
      const leftSamples = this.evaluateVectorExpression(
        scalarRightMatch[1],
        evalTimeSec,
        workspaceFilter
      );
      const op = scalarRightMatch[2];
      const rhs = Number(scalarRightMatch[3]);
      return leftSamples.map((s) => {
        const lhs = Number(s.value[1]);
        const nextVal =
          op === '*'
            ? lhs * rhs
            : op === '/'
              ? rhs !== 0
                ? lhs / rhs
                : 0
              : op === '+'
                ? lhs + rhs
                : lhs - rhs;
        const metricCopy = { ...s.metric };
        delete metricCopy.__name__;
        return {
          metric: metricCopy,
          value: [evalTimeSec, String(Number(nextVal.toFixed(6)))],
        };
      });
    }

    // 5. Base vector selector
    const selector = parsePromQLSelector(expr);
    const results: PromQLInstantVectorSample[] = [];
    const lookbackSec = Math.max(this.config.retentionSeconds, 300);

    for (const series of this.seriesMap.values()) {
      if (!matchesPromQLSelector(series, selector, workspaceFilter)) continue;
      const point = this.findLatestPointAtOrBefore(series, evalTimeSec, lookbackSec);
      if (!point) continue;

      results.push({
        metric: {
          __name__: series.metricName,
          ...series.labels,
        },
        value: [evalTimeSec, String(point.v)],
      });
    }

    return results;
  }

  private hasBalancedParensAndBraces(str: string): boolean {
    let parens = 0;
    let braces = 0;
    for (const ch of str) {
      if (ch === '(') parens++;
      else if (ch === ')') parens--;
      else if (ch === '{') braces++;
      else if (ch === '}') braces--;
      if (parens < 0 || braces < 0) return false;
    }
    return parens === 0 && braces === 0;
  }

  private findLatestPointAtOrBefore(
    series: TSDBTimeSeries,
    evalTimeSec: number,
    maxLookbackSec: number
  ): TSDBDataPoint | null {
    const pts = series.points;
    if (pts.length === 0) return null;

    // If evaluation time is slightly before the first scrape (e.g. range query window),
    // fall back to earliest available point if within retention window
    for (let i = pts.length - 1; i >= 0; i--) {
      if (pts[i].t <= evalTimeSec + 1) {
        if (evalTimeSec - pts[i].t <= maxLookbackSec) {
          return pts[i];
        }
        return null;
      }
    }
    return pts[0];
  }

  private evaluateRangeFunction(
    fn: string,
    selector: ParsedVectorSelector,
    evalTimeSec: number,
    workspaceFilter?: string | null
  ): PromQLInstantVectorSample[] {
    const windowSec = selector.rangeSeconds || 300;
    const minSec = evalTimeSec - windowSec;
    const results: PromQLInstantVectorSample[] = [];

    for (const series of this.seriesMap.values()) {
      if (!matchesPromQLSelector(series, selector, workspaceFilter)) continue;
      if (series.points.length === 0) continue;

      const windowPoints = series.points.filter(
        (p) => p.t >= minSec && p.t <= evalTimeSec + 1
      );
      const pts =
        windowPoints.length > 0
          ? windowPoints
          : [series.points[series.points.length - 1]];

      let computedValue = 0;
      if (fn === 'avg_over_time') {
        computedValue = pts.reduce((acc, p) => acc + p.v, 0) / pts.length;
      } else if (fn === 'sum_over_time') {
        computedValue = pts.reduce((acc, p) => acc + p.v, 0);
      } else if (fn === 'max_over_time') {
        computedValue = Math.max(...pts.map((p) => p.v));
      } else if (fn === 'min_over_time') {
        computedValue = Math.min(...pts.map((p) => p.v));
      } else if (fn === 'increase' || fn === 'rate' || fn === 'irate') {
        if (pts.length >= 2) {
          const first = fn === 'irate' ? pts[pts.length - 2] : pts[0];
          const last = pts[pts.length - 1];
          const deltaVal = Math.max(0, last.v - first.v);
          const deltaTime = Math.max(1, last.t - first.t);
          computedValue =
            fn === 'increase' ? deltaVal * (windowSec / deltaTime) : deltaVal / deltaTime;
        } else {
          // Single-sample fallback so newly scraped counters still return deterministic non-NaN rate
          computedValue = fn === 'increase' ? pts[0].v : Number((pts[0].v / windowSec).toFixed(6));
        }
      }

      const metricLabels = { ...series.labels };
      results.push({
        metric: metricLabels,
        value: [evalTimeSec, String(Number(computedValue.toFixed(6)))],
      });
    }

    return results;
  }

  private computeAggregation(
    op: string,
    samples: PromQLInstantVectorSample[],
    clauseKind: 'by' | 'without' | '',
    clauseLabels: string[],
    kParam: number,
    evalTimeSec: number
  ): PromQLInstantVectorSample[] {
    if (op === 'topk' || op === 'bottomk') {
      const sorted = [...samples].sort((a, b) => {
        const va = Number(a.value[1]);
        const vb = Number(b.value[1]);
        return op === 'topk' ? vb - va : va - vb;
      });
      return sorted.slice(0, kParam);
    }

    const groups = new Map<
      string,
      { labels: Record<string, string>; values: number[] }
    >();

    for (const sample of samples) {
      const groupLabels: Record<string, string> = {};
      if (clauseKind === 'by') {
        for (const lbl of clauseLabels) {
          if (sample.metric[lbl] !== undefined) {
            groupLabels[lbl] = sample.metric[lbl];
          }
        }
      } else if (clauseKind === 'without') {
        const excluded = new Set([...clauseLabels, '__name__']);
        for (const [k, v] of Object.entries(sample.metric)) {
          if (!excluded.has(k)) {
            groupLabels[k] = v;
          }
        }
      }

      const groupKey = buildSeriesFingerprint('agg', groupLabels);
      let entry = groups.get(groupKey);
      if (!entry) {
        entry = { labels: groupLabels, values: [] };
        groups.set(groupKey, entry);
      }
      entry.values.push(Number(sample.value[1]));
    }

    const aggregated: PromQLInstantVectorSample[] = [];
    for (const group of groups.values()) {
      const vals = group.values;
      if (vals.length === 0) continue;
      let val = 0;
      if (op === 'sum') {
        val = vals.reduce((a, b) => a + b, 0);
      } else if (op === 'avg') {
        val = vals.reduce((a, b) => a + b, 0) / vals.length;
      } else if (op === 'min') {
        val = Math.min(...vals);
      } else if (op === 'max') {
        val = Math.max(...vals);
      } else if (op === 'count') {
        val = vals.length;
      }
      aggregated.push({
        metric: group.labels,
        value: [evalTimeSec, String(Number(val.toFixed(6)))],
      });
    }

    return aggregated;
  }

  private computeHistogramQuantile(
    phi: number,
    bucketSamples: PromQLInstantVectorSample[],
    evalTimeSec: number
  ): PromQLInstantVectorSample[] {
    const clampedPhi = Math.max(0, Math.min(1, Number.isFinite(phi) ? phi : 0.95));
    const groups = new Map<
      string,
      {
        labels: Record<string, string>;
        buckets: Array<{ le: number; count: number }>;
      }
    >();

    for (const sample of bucketSamples) {
      const rawLe = sample.metric.le;
      if (rawLe === undefined) continue;
      const le =
        rawLe === '+Inf' || rawLe === 'Inf' ? Number.POSITIVE_INFINITY : Number(rawLe);
      if (Number.isNaN(le)) continue;

      const groupLabels: Record<string, string> = {};
      for (const [k, v] of Object.entries(sample.metric)) {
        if (k !== 'le' && k !== '__name__') {
          groupLabels[k] = v;
        }
      }
      const key = buildSeriesFingerprint('hist', groupLabels);
      let group = groups.get(key);
      if (!group) {
        group = { labels: groupLabels, buckets: [] };
        groups.set(key, group);
      }
      group.buckets.push({ le, count: Number(sample.value[1]) });
    }

    const output: PromQLInstantVectorSample[] = [];
    for (const group of groups.values()) {
      const sorted = group.buckets.sort((a, b) => a.le - b.le);
      if (sorted.length === 0) continue;
      const total = sorted[sorted.length - 1].count;
      if (total <= 0) {
        output.push({
          metric: group.labels,
          value: [evalTimeSec, '0'],
        });
        continue;
      }

      const targetRank = clampedPhi * total;
      let prevCount = 0;
      let prevBound = 0;
      let quantileValue = 0;

      for (const b of sorted) {
        if (!Number.isFinite(b.le)) {
          quantileValue = prevBound;
          break;
        }
        if (b.count >= targetRank) {
          const bucketDelta = b.count - prevCount;
          const fraction =
            bucketDelta > 0 ? (targetRank - prevCount) / bucketDelta : 0;
          quantileValue = prevBound + (b.le - prevBound) * fraction;
          break;
        }
        prevCount = b.count;
        prevBound = b.le;
        quantileValue = b.le;
      }

      output.push({
        metric: group.labels,
        value: [evalTimeSec, String(Number(quantileValue.toFixed(3)))],
      });
    }

    return output;
  }

  /**
   * Lists all label names present in the TSDB (scoped by workspaceFilter when provided).
   */
  public getLabelNames(workspaceFilter?: string | null): string[] {
    const names = new Set<string>(['__name__']);
    const selector: ParsedVectorSelector = {
      metricName: '',
      matchers: [],
      rangeSeconds: null,
    };
    for (const series of this.seriesMap.values()) {
      if (!matchesPromQLSelector(series, selector, workspaceFilter)) continue;
      for (const k of Object.keys(series.labels)) {
        names.add(k);
      }
    }
    return Array.from(names).sort();
  }

  /**
   * Lists all values for a given label name (e.g. `/api/v1/label/workspace_id/values`
   * or `/api/v1/label/__name__/values`), scoped by `workspaceFilter`.
   */
  public getLabelValues(labelName: string, workspaceFilter?: string | null): string[] {
    const values = new Set<string>();
    const selector: ParsedVectorSelector = {
      metricName: '',
      matchers: [],
      rangeSeconds: null,
    };
    for (const series of this.seriesMap.values()) {
      if (!matchesPromQLSelector(series, selector, workspaceFilter)) continue;
      if (labelName === '__name__') {
        values.add(series.metricName);
      } else if (series.labels[labelName] !== undefined) {
        values.add(series.labels[labelName]);
      }
    }
    return Array.from(values).sort();
  }

  /**
   * Finds matching series label sets for `/api/v1/series?match[]=...`
   */
  public getMatchingSeries(
    matchSelectors: string[],
    workspaceFilter?: string | null
  ): Array<Record<string, string>> {
    const selectors =
      matchSelectors.length > 0
        ? matchSelectors.map((m) => parsePromQLSelector(m))
        : [{ metricName: '', matchers: [], rangeSeconds: null }];

    const matched = new Map<string, Record<string, string>>();
    for (const series of this.seriesMap.values()) {
      const ok = selectors.some((sel) =>
        matchesPromQLSelector(series, sel, workspaceFilter)
      );
      if (ok) {
        matched.set(series.fingerprint, {
          __name__: series.metricName,
          ...series.labels,
        });
      }
    }
    return Array.from(matched.values());
  }

  /**
   * Returns metric metadata map formatted for `/api/v1/metadata`.
   */
  public getMetadata(): Record<
    string,
    Array<{ type: PrometheusMetricType; help: string; unit: string }>
  > {
    const out: Record<
      string,
      Array<{ type: PrometheusMetricType; help: string; unit: string }>
    > = {};
    for (const [k, meta] of this.metadataMap.entries()) {
      out[k] = [
        {
          type: meta.type,
          help: meta.help,
          unit: meta.unit,
        },
      ];
    }
    return out;
  }

  /**
   * Returns active scrape targets for `/api/v1/targets`, scoped to `workspaceFilter` when provided.
   */
  public getTargets(workspaceFilter?: string | null): {
    activeTargets: PrometheusScrapeTarget[];
    droppedTargets: never[];
  } {
    const all = Array.from(this.targetsMap.values());
    if (!workspaceFilter || !workspaceFilter.trim()) {
      return { activeTargets: all, droppedTargets: [] };
    }
    const clean = workspaceFilter.trim().toLowerCase();
    const filtered = all.filter(
      (t) =>
        t.workspaceId.toLowerCase() === clean ||
        t.workspaceNamespace.toLowerCase() === clean ||
        (t.labels.workspace_slug || '').toLowerCase() === clean
    );
    return { activeTargets: filtered, droppedTargets: [] };
  }

  /**
   * Returns TSDB cardinality and head stats for `/api/v1/status/tsdb`.
   */
  public getTSDBStatus(workspaceFilter?: string | null): {
    headStats: {
      numSeries: number;
      numLabelPairs: number;
      chunkCount: number;
      minTime: number;
      maxTime: number;
    };
    seriesCountByMetricName: Array<{ name: string; value: number }>;
    labelValueCountByLabelName: Array<{ name: string; value: number }>;
  } {
    const metricCounts = new Map<string, number>();
    const labelValueSets = new Map<string, Set<string>>();
    const selector: ParsedVectorSelector = {
      metricName: '',
      matchers: [],
      rangeSeconds: null,
    };

    let numSeries = 0;
    let minTime = Date.now();
    let maxTime = 0;

    for (const series of this.seriesMap.values()) {
      if (!matchesPromQLSelector(series, selector, workspaceFilter)) continue;
      numSeries++;
      metricCounts.set(
        series.metricName,
        (metricCounts.get(series.metricName) || 0) + 1
      );
      for (const [k, v] of Object.entries(series.labels)) {
        let set = labelValueSets.get(k);
        if (!set) {
          set = new Set();
          labelValueSets.set(k, set);
        }
        set.add(v);
      }
      if (series.points.length > 0) {
        const firstMs = Math.round(series.points[0].t * 1000);
        const lastMs = Math.round(series.points[series.points.length - 1].t * 1000);
        if (firstMs < minTime) minTime = firstMs;
        if (lastMs > maxTime) maxTime = lastMs;
      }
    }

    const seriesCountByMetricName = Array.from(metricCounts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const labelValueCountByLabelName = Array.from(labelValueSets.entries())
      .map(([name, set]) => ({ name, value: set.size }))
      .sort((a, b) => b.value - a.value);

    return {
      headStats: {
        numSeries,
        numLabelPairs: labelValueCountByLabelName.reduce((a, b) => a + b.value, 0),
        chunkCount: numSeries,
        minTime: numSeries > 0 ? minTime : 0,
        maxTime: numSeries > 0 ? maxTime : 0,
      },
      seriesCountByMetricName,
      labelValueCountByLabelName,
    };
  }

  /**
   * Evaluates built-in Prometheus alerting rules for `/api/v1/rules` and `/api/v1/alerts`.
   */
  public evaluateAlertRules(workspaceFilter?: string | null): {
    groups: Array<{
      name: string;
      file: string;
      rules: PrometheusAlertRule[];
      interval: number;
      evaluationTime: number;
      lastEvaluation: string;
    }>;
    alerts: PrometheusAlertInstance[];
  } {
    const nowIso = new Date().toISOString();
    const nowSec = Number((Date.now() / 1000).toFixed(3));
    const allAlerts: PrometheusAlertInstance[] = [];

    const ruleDefinitions: Array<{
      name: string;
      query: string;
      threshold: (val: number) => boolean;
      severity: 'critical' | 'warning';
      summary: string;
    }> = [
      {
        name: 'WorkspaceCreditUtilizationHigh',
        query: 'release_gate_workspace_credits_utilization_ratio',
        threshold: (v) => v >= 0.75,
        severity: 'warning',
        summary: 'Workspace credit utilization has exceeded 75% of plan allowance',
      },
      {
        name: 'SiteReleaseGateNoGo',
        query: 'release_gate_site_verdict_status{verdict="NO-GO"}',
        threshold: (v) => v === 0,
        severity: 'critical',
        summary: 'Site release gate verdict is NO-GO due to unwaived 3-Dim edge diffs',
      },
      {
        name: 'EdgeSyntheticsHighP95Latency',
        query: 'release_gate_run_latency_p95_ms',
        threshold: (v) => v > 1200,
        severity: 'warning',
        summary: 'Synthetic run P95 edge latency exceeded 1200ms SLA threshold',
      },
    ];

    const rules: PrometheusAlertRule[] = ruleDefinitions.map((def) => {
      const vector = this.evaluateVectorExpression(
        def.query,
        nowSec,
        workspaceFilter
      );
      const ruleAlerts: PrometheusAlertInstance[] = [];
      for (const sample of vector) {
        const val = Number(sample.value[1]);
        if (def.threshold(val)) {
          const alert: PrometheusAlertInstance = {
            labels: {
              alertname: def.name,
              severity: def.severity,
              ...sample.metric,
            },
            annotations: {
              summary: def.summary,
              value: sample.value[1],
            },
            state: 'firing',
            activeAt: this.lastScrapeAt || nowIso,
            value: sample.value[1],
          };
          ruleAlerts.push(alert);
          allAlerts.push(alert);
        }
      }

      return {
        name: def.name,
        query: def.query,
        duration: 0,
        labels: { severity: def.severity },
        annotations: { summary: def.summary },
        alerts: ruleAlerts,
        health: 'ok',
        type: 'alerting',
        lastEvaluation: nowIso,
        evaluationTime: 0.001,
      };
    });

    return {
      groups: [
        {
          name: 'release-gate.workspace.rules',
          file: 'infra/grafana/prometheus-scrape.yml',
          rules,
          interval: Math.round(this.config.scrapeIntervalMs / 1000),
          evaluationTime: 0.003,
          lastEvaluation: nowIso,
        },
      ],
      alerts: allAlerts,
    };
  }

  private loadFromDisk(): void {
    if (!this.config.storagePath) return;
    try {
      if (!fs.existsSync(this.config.storagePath)) return;
      const stat = fs.statSync(this.config.storagePath);
      if (stat.size > 2 * 1024 * 1024) {
        // Rotate oversized legacy TSDB file so startup never blocks on multi-MB JSON parse
        fs.unlinkSync(this.config.storagePath);
        return;
      }
      const raw = JSON.parse(fs.readFileSync(this.config.storagePath, 'utf-8'));
      if (Array.isArray(raw?.series)) {
        for (const s of raw.series as TSDBTimeSeries[]) {
          if (s?.fingerprint && s?.metricName && Array.isArray(s.points)) {
            this.seriesMap.set(s.fingerprint, {
              ...s,
              points: s.points.slice(-this.config.maxPointsPerSeries),
            });
          }
        }
      }
      if (raw?.metadata && typeof raw.metadata === 'object') {
        for (const [k, v] of Object.entries(
          raw.metadata as Record<string, PrometheusMetricMetadata>
        )) {
          this.metadataMap.set(k, v);
        }
      }
      if (typeof raw?.scrapeCount === 'number') {
        this.scrapeCount = raw.scrapeCount;
      }
      if (typeof raw?.lastScrapeAt === 'string') {
        this.lastScrapeAt = raw.lastScrapeAt;
      }
    } catch {
      // Non-fatal if TSDB cache is empty or rotates
    }
  }

  private saveToDisk(): void {
    if (!this.config.storagePath) return;
    try {
      const dir = path.dirname(this.config.storagePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const metadataObj: Record<string, PrometheusMetricMetadata> = {};
      for (const [k, v] of this.metadataMap.entries()) {
        metadataObj[k] = v;
      }
      fs.writeFileSync(
        this.config.storagePath,
        JSON.stringify({
          scrapeCount: this.scrapeCount,
          lastScrapeAt: this.lastScrapeAt,
          metadata: metadataObj,
          series: Array.from(this.seriesMap.values()),
        }),
        'utf-8'
      );
    } catch {
      // Ignore transient disk write errors
    }
  }
}
