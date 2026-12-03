import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_TEMPLATE_CONFIG } from '../config/template.config';
import { INITIAL_RULES, INITIAL_RUNS } from '../data/mockStore';
import {
  BuiltinPrometheusCollector,
  parsePrometheusTextToSamples,
} from './builtinPrometheusEngine';
import {
  buildPrometheusMetricsPayload,
  escapePrometheusLabelValue,
  filterWorkspacesByNamespace,
  formatWorkspaceNamespaceUrn,
} from './metricsExporterEngine';
import { OrgNamespaceManager } from './orgNamespaceEngine';
import { SaaSTenantManager } from './saasTenantEngine';

describe('metricsExporterEngine & Absolute Workspace Namespace Isolation', () => {
  it('formats canonical workspace namespace URN and escapes Prometheus label values safely', () => {
    const urn = formatWorkspaceNamespaceUrn('org-acme-01', 'Acme Cloud Prod');
    assert.equal(urn, 'urn:release-gate:workspace:acme-cloud-prod:org-acme-01');

    const escaped = escapePrometheusLabelValue('quote "slash \\ newline \n end');
    assert.equal(escaped, 'quote \\"slash \\\\ newline \\n end');
  });

  it('guarantees absolute workspace namespace isolation: deep-clones properties, suites, runs, and waivers with zero cross-workspace mutation or re-injection', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-ns-test-'));
    try {
      const mgr = new OrgNamespaceManager(tmpDir);
      const sharedTemplateProp = JSON.parse(
        JSON.stringify(DEFAULT_TEMPLATE_CONFIG.properties[0])
      );
      const sharedSuite = JSON.parse(
        JSON.stringify(DEFAULT_TEMPLATE_CONFIG.testSuite.slice(0, 3))
      );

      const wsAlpha = mgr.ensureOrgNamespace({
        orgId: 'org-alpha',
        orgSlug: 'alpha-team',
        orgName: 'Alpha Workspace',
        planTier: 'PRO',
        initialProperties: [sharedTemplateProp],
        initialSuitesByAppId: { [sharedTemplateProp.id]: sharedSuite },
        initialRuns: INITIAL_RUNS.filter((r) => r.appId === sharedTemplateProp.id),
        initialRules: INITIAL_RULES,
      });

      const wsBeta = mgr.ensureOrgNamespace({
        orgId: 'org-beta',
        orgSlug: 'beta-team',
        orgName: 'Beta Workspace',
        planTier: 'FREE',
        initialProperties: [sharedTemplateProp],
        initialSuitesByAppId: { [sharedTemplateProp.id]: sharedSuite },
        initialRuns: INITIAL_RUNS.filter((r) => r.appId === sharedTemplateProp.id),
        initialRules: [],
      });

      assert.equal(
        wsAlpha.namespaceUrn,
        'urn:release-gate:workspace:alpha-team:org-alpha'
      );
      assert.equal(
        wsBeta.namespaceUrn,
        'urn:release-gate:workspace:beta-team:org-beta'
      );
      assert.equal(wsAlpha.initialized, true);
      assert.equal(wsBeta.initialized, true);

      // Mutating a property name and test suite in Alpha must NEVER affect Beta
      const mutatedProp = { ...wsAlpha.properties[0], name: 'Alpha Exclusive Storefront' };
      mgr.saveOrgWorkspaceState({
        orgId: 'org-alpha',
        properties: [mutatedProp],
        suitesByAppId: {
          [sharedTemplateProp.id]: [
            { ...sharedSuite[0], name: 'Alpha Custom Checkout Check' },
          ],
        },
        replaceSuites: true,
      });

      const reloadedAlpha = mgr.findOrgNamespace('alpha-team');
      const reloadedBeta = mgr.findOrgNamespace('urn:release-gate:workspace:beta-team:org-beta');
      assert.ok(reloadedAlpha);
      assert.ok(reloadedBeta);

      assert.equal(reloadedAlpha.properties[0].name, 'Alpha Exclusive Storefront');
      assert.notEqual(
        reloadedBeta.properties[0].name,
        'Alpha Exclusive Storefront'
      );
      assert.equal(reloadedBeta.properties[0].name, sharedTemplateProp.name);
      assert.equal(reloadedAlpha.suitesByAppId[sharedTemplateProp.id].length, 1);
      assert.equal(reloadedBeta.suitesByAppId[sharedTemplateProp.id].length, 3);

      // Deleting all properties in Alpha must stay empty (0 properties) and never re-inject defaults
      mgr.saveOrgWorkspaceState({
        orgId: 'org-alpha',
        properties: [],
        replaceSuites: true,
        suitesByAppId: {},
      });
      const emptyAlpha = mgr.ensureOrgNamespace({ orgId: 'org-alpha' });
      assert.equal(emptyAlpha.properties.length, 0);
      assert.equal(emptyAlpha.initialized, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('binds org API keys strictly to their workspace namespace via resolveApiKeyContext', () => {
    const tmpFile = path.join(
      os.tmpdir(),
      `saas-key-ns-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    );
    try {
      const tenantMgr = new SaaSTenantManager(tmpFile);
      const createdOrg = tenantMgr.createOrganization({
        actorUserId: 'usr-01-principal',
        name: 'Grafana Telemetry Team',
        slug: 'grafana-telemetry',
        planTier: 'ENTERPRISE',
      });

      const { rawSecretKey, apiKey } = tenantMgr.createOrgApiKey({
        actorUserId: 'usr-01-principal',
        orgId: createdOrg.orgId,
        label: 'Grafana Prometheus Scraper',
        scopes: ['verdicts:read'],
      });

      const resolved = tenantMgr.resolveApiKeyContext(rawSecretKey);
      assert.ok(resolved);
      assert.equal(resolved.org.orgId, createdOrg.orgId);
      assert.equal(resolved.org.slug, 'grafana-telemetry');
      assert.equal(resolved.apiKey.keyId, apiKey.keyId);

      // Revoking the key immediately blocks resolution
      tenantMgr.revokeOrgApiKey({
        actorUserId: 'usr-01-principal',
        orgId: createdOrg.orgId,
        keyId: apiKey.keyId,
      });
      assert.equal(tenantMgr.resolveApiKeyContext(rawSecretKey), null);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('serializes RFC-compliant Prometheus and OpenMetrics payloads and enforces single-workspace scrape filtering', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prom-exp-test-'));
    try {
      const mgr = new OrgNamespaceManager(tmpDir);
      const propA = DEFAULT_TEMPLATE_CONFIG.properties[0];
      const propB = DEFAULT_TEMPLATE_CONFIG.properties[1];

      const nsA = mgr.ensureOrgNamespace({
        orgId: 'org-prod-alpha',
        orgSlug: 'prod-alpha',
        orgName: 'Prod Alpha Org',
        planTier: 'ENTERPRISE',
        initialProperties: [propA],
        initialRuns: INITIAL_RUNS.filter((r) => r.appId === propA.id),
        initialRules: INITIAL_RULES,
      });
      mgr.trackAndEnforceAction({
        orgId: 'org-prod-alpha',
        userId: 'usr-01-principal',
        userEmail: 'satish@company.com',
        category: 'SYNTHETIC_RUN',
        action: 'TRIGGER_SYNTHETIC_GATE_RUN',
        target: propA.id,
      });

      const nsB = mgr.ensureOrgNamespace({
        orgId: 'org-staging-beta',
        orgSlug: 'staging-beta',
        orgName: 'Staging Beta Org',
        planTier: 'FREE',
        initialProperties: [propB],
        initialRuns: INITIAL_RUNS.filter((r) => r.appId === propB.id),
        initialRules: INITIAL_RULES,
      });

      const workspaces = [
        { namespace: nsA, defaultRules: INITIAL_RULES },
        { namespace: nsB, defaultRules: INITIAL_RULES },
      ];

      // 1. Multi-workspace scrape
      const allMetrics = buildPrometheusMetricsPayload({
        workspaces,
        openMetricsEOF: true,
      });

      assert.ok(allMetrics.includes('# HELP release_gate_workspace_info'));
      assert.ok(allMetrics.includes('# TYPE release_gate_workspace_info gauge'));
      assert.ok(
        allMetrics.includes(
          'workspace_namespace="urn:release-gate:workspace:prod-alpha:org-prod-alpha"'
        )
      );
      assert.ok(
        allMetrics.includes(
          'workspace_namespace="urn:release-gate:workspace:staging-beta:org-staging-beta"'
        )
      );
      assert.ok(allMetrics.includes('release_gate_workspace_quota_used{'));
      assert.ok(allMetrics.includes('release_gate_workspace_credits_closing_balance{'));
      assert.ok(allMetrics.includes('release_gate_site_verdict_status{'));
      assert.ok(allMetrics.includes('release_gate_run_latency_ms_bucket{'));
      assert.ok(allMetrics.includes('# EOF'));

      // 2. Single-workspace namespace scrape (strictly isolates prod-alpha, zero staging-beta leakage)
      const filteredList = filterWorkspacesByNamespace(workspaces, 'prod-alpha');
      assert.equal(filteredList.length, 1);
      assert.equal(filteredList[0].namespace.orgId, 'org-prod-alpha');

      const scopedMetrics = buildPrometheusMetricsPayload({
        workspaces,
        workspaceFilter: 'org-prod-alpha',
      });
      assert.ok(scopedMetrics.includes('workspace_id="org-prod-alpha"'));
      assert.ok(!scopedMetrics.includes('workspace_id="org-staging-beta"'));
      assert.ok(
        scopedMetrics.includes(
          'release_gate_exporter_workspaces_scraped_total{namespace_scope="org-prod-alpha"} 1'
        )
      );

      // 3. Built-in Prometheus TSDB Collector & PromQL HTTP API v1 Evaluation
      const tsdbPath = path.join(tmpDir, 'builtin-prometheus-tsdb.json');
      const collector = new BuiltinPrometheusCollector({
        storagePath: tsdbPath,
        retentionSeconds: 3600,
      });

      const parsedExposition = parsePrometheusTextToSamples(allMetrics);
      assert.ok(parsedExposition.samples.length > 15);
      assert.equal(
        parsedExposition.metadata.release_gate_workspace_info?.type,
        'gauge'
      );

      const t1 = Date.now() - 15000;
      const t2 = Date.now();
      collector.ingestExpositionText(allMetrics, {
        timestampMs: t1,
        workspaces,
      });
      const ingestReport = collector.ingestExpositionText(allMetrics, {
        timestampMs: t2,
        workspaces,
      });
      assert.ok(ingestReport.samplesIngested > 15);
      assert.ok(ingestReport.seriesTotal > 10);

      // Instant PromQL query across all workspaces
      const allInfoRes = collector.queryInstant('release_gate_workspace_info');
      assert.equal(allInfoRes.status, 'success');
      assert.equal(allInfoRes.data?.resultType, 'vector');
      const allInfoVector = allInfoRes.data?.result as Array<{
        metric: Record<string, string>;
        value: [number, string];
      }>;
      assert.equal(allInfoVector.length, 2);

      // Instant PromQL query isolated strictly to workspace "org-prod-alpha"
      const scopedInfoRes = collector.queryInstant(
        'release_gate_workspace_info',
         undefined,
        'org-prod-alpha'
      );
      const scopedVector = scopedInfoRes.data?.result as Array<{
        metric: Record<string, string>;
        value: [number, string];
      }>;
      assert.equal(scopedVector.length, 1);
      assert.equal(scopedVector[0].metric.workspace_id, 'org-prod-alpha');

      // Aggregation PromQL query: sum(release_gate_workspace_quota_used) by (workspace_id)
      const aggRes = collector.queryInstant(
        'sum(release_gate_workspace_quota_used) by (workspace_id)'
      );
      assert.equal(aggRes.status, 'success');
      const aggVector = aggRes.data?.result as Array<{
        metric: Record<string, string>;
        value: [number, string];
      }>;
      assert.equal(aggVector.length, 2);

      // Histogram quantile PromQL query: histogram_quantile(0.95, release_gate_run_latency_ms_bucket)
      const histRes = collector.queryInstant(
        'histogram_quantile(0.95, release_gate_run_latency_ms_bucket)'
      );
      assert.equal(histRes.status, 'success');
      const histVector = histRes.data?.result as Array<{
        metric: Record<string, string>;
        value: [number, string];
      }>;
      assert.ok(histVector.length >= 1);
      assert.ok(Number(histVector[0].value[1]) > 0);

      // Range PromQL query for Grafana time-series matrix
      const rangeRes = collector.queryRange({
        query: 'release_gate_workspace_credits_closing_balance',
        startSec: Math.floor(t1 / 1000),
        endSec: Math.floor(t2 / 1000),
        stepSec: 15,
        workspaceFilter: 'org-prod-alpha',
      });
      assert.equal(rangeRes.status, 'success');
      assert.equal(rangeRes.data?.resultType, 'matrix');
      const matrix = rangeRes.data?.result as Array<{
        metric: Record<string, string>;
        values: Array<[number, string]>;
      }>;
      assert.equal(matrix.length, 1);
      assert.equal(matrix[0].metric.workspace_id, 'org-prod-alpha');
      assert.ok(matrix[0].values.length >= 1);

      // Targets, label values, and TSDB status
      const wsValues = collector.getLabelValues('workspace_id');
      assert.deepEqual(wsValues, ['org-prod-alpha', 'org-staging-beta']);
      const scopedWsValues = collector.getLabelValues('workspace_id', 'org-prod-alpha');
      assert.deepEqual(scopedWsValues, ['org-prod-alpha']);

      const targets = collector.getTargets('org-prod-alpha');
      assert.equal(targets.activeTargets.length, 1);
      assert.equal(targets.activeTargets[0].workspaceId, 'org-prod-alpha');
      assert.equal(targets.activeTargets[0].health, 'up');

      const tsdbStatus = collector.getTSDBStatus('org-prod-alpha');
      assert.ok(tsdbStatus.headStats.numSeries > 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

