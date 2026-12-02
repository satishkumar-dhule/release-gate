import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OrgNamespaceManager, ORG_TIER_CAPACITY_LIMITS } from './orgNamespaceEngine';

test('OrgNamespaceManager provisions completely independent namespaces per organization', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'org-ns-test-'));
  try {
    const mgr = new OrgNamespaceManager(tmpDir);

    const orgA = mgr.ensureOrgNamespace({
      orgId: 'org-alpha',
      orgSlug: 'alpha-cloud',
      orgName: 'Alpha Cloud',
      planTier: 'FREE',
    });

    const orgB = mgr.ensureOrgNamespace({
      orgId: 'org-beta',
      orgSlug: 'beta-global',
      orgName: 'Beta Global',
      planTier: 'ENTERPRISE',
    });

    assert.equal(Object.keys(ORG_TIER_CAPACITY_LIMITS).length, 3);
    assert.equal(orgA.limits.maxProperties, 2);
    assert.equal(orgA.limits.maxDailyRuns, 15);
    assert.equal(orgA.limits.maxMonthlyAiEvaluations, 30);
    assert.equal(orgA.limits.maxApiKeys, 1);
    assert.equal(orgA.limits.maxMembers, 1);
    assert.equal(orgA.limits.maxChecksPerProperty, 5);
    assert.equal(orgB.limits.maxProperties, 15);
    assert.equal(orgB.limits.maxDailyRuns, 500);
    assert.equal(orgB.limits.maxMonthlyAiEvaluations, 1500);
    assert.equal(orgB.limits.maxApiKeys, 15);
    assert.equal(orgB.limits.maxMembers, 15);
    assert.equal(orgB.limits.maxChecksPerProperty, 40);

    // Mutate orgA waivers and properties; verify orgB is untouched
    mgr.saveOrgWorkspaceState({
      orgId: 'org-alpha',
      waivers: {
        acceptedCookies: ['alpha_only_cookie'],
        acceptedVisualTests: ['T01'],
        acceptedRules: [],
        acceptedVisualParams: {},
      },
    });

    const checkA = mgr.ensureOrgNamespace({ orgId: 'org-alpha' });
    const checkB = mgr.ensureOrgNamespace({ orgId: 'org-beta' });

    assert.deepEqual(checkA.waivers.acceptedCookies, ['alpha_only_cookie']);
    assert.deepEqual(checkB.waivers.acceptedCookies, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('OrgNamespaceManager tracks all user actions and hard-blocks when capacity limit is reached', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'org-quota-test-'));
  try {
    const mgr = new OrgNamespaceManager(tmpDir);
    mgr.ensureOrgNamespace({
      orgId: 'org-free-tier',
      orgSlug: 'free-team',
      orgName: 'Free Team Org',
      planTier: 'FREE',
    });

    // Set a tight daily run limit of 2 to test hard blocking
    mgr.configureOrgCapacity({
      orgId: 'org-free-tier',
      customLimits: {
        maxDailyRuns: 2,
        maxProperties: 1,
        maxMonthlyAiEvaluations: 1,
      },
    });

    // Run 1 -> ALLOWED
    const r1 = mgr.trackAndEnforceAction({
      orgId: 'org-free-tier',
      userId: 'usr-alex',
      userEmail: 'alex@company.com',
      category: 'SYNTHETIC_RUN',
      action: 'TRIGGER_LIVE_SYNTHETIC_RUN',
      target: 'www.prod.staging',
    });
    assert.equal(r1.allowed, true);
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.used, 1);
    assert.equal(r1.remaining, 1);

    // Run 2 -> ALLOWED (hits limit 2/2)
    const r2 = mgr.trackAndEnforceAction({
      orgId: 'org-free-tier',
      userId: 'usr-alex',
      userEmail: 'alex@company.com',
      category: 'SYNTHETIC_RUN',
      action: 'TRIGGER_LIVE_SYNTHETIC_RUN',
      target: 'www.prod.staging',
    });
    assert.equal(r2.allowed, true);
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.used, 2);
    assert.equal(r2.remaining, 0);

    // Run 3 -> BLOCKED_CAPACITY (429)
    const r3 = mgr.trackAndEnforceAction({
      orgId: 'org-free-tier',
      userId: 'usr-alex',
      userEmail: 'alex@company.com',
      category: 'SYNTHETIC_RUN',
      action: 'TRIGGER_LIVE_SYNTHETIC_RUN',
      target: 'www.prod.staging',
    });
    assert.equal(r3.allowed, false);
    assert.equal(r3.statusCode, 429);
    assert.equal(r3.ledgerEntry.outcome, 'BLOCKED_CAPACITY');
    assert.ok(r3.reason?.includes('capacity limit (2/2)'));

    // Verify user summary tracks blocked count and rate-limited flag
    const ns = mgr.ensureOrgNamespace({ orgId: 'org-free-tier' });
    const userSummary = ns.userSummaries['usr-alex'];
    assert.equal(userSummary.runsTriggered, 2);
    assert.equal(userSummary.blockedByCapacityCount, 1);
    assert.equal(userSummary.isCurrentlyRateLimited, true);

    // Verify cryptographic hash chain integrity of the activity ledger
    const integrity = mgr.verifyOrgLedgerIntegrity('org-free-tier');
    assert.equal(integrity.valid, true);
    assert.equal(integrity.checkedCount, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

import {
  buildConsumptionBankStatement,
  buildWorkspaceConsumptionReport,
  classifyConsumptionAlertLevel,
  exportBankStatementCsv,
  exportConsumptionReportCsv,
} from './consumptionTrackerEngine';
import { DEFAULT_TEMPLATE_CONFIG } from '../config/template.config';

test('Multi-Layer SaaS Consumption Tracker computes 4 consumption layers, cost-gate savings, site/member attribution, and threshold alerts', () => {
  assert.equal(classifyConsumptionAlertLevel(42), 'NORMAL');
  assert.equal(classifyConsumptionAlertLevel(75), 'WARNING_75');
  assert.equal(classifyConsumptionAlertLevel(92), 'CRITICAL_90');
  assert.equal(classifyConsumptionAlertLevel(100), 'EXHAUSTED_100');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'org-consumption-test-'));
  try {
    const mgr = new OrgNamespaceManager(tmpDir);
    const ns = mgr.ensureOrgNamespace({
      orgId: 'org-acme-pro',
      orgSlug: 'acme-pro',
      orgName: 'Acme Cloud Release Team',
      planTier: 'PRO',
      initialProperties: DEFAULT_TEMPLATE_CONFIG.properties.slice(0, 3),
    });

    // Simulate 82 daily runs (82% of 100 PRO limit -> WARNING_75 alert) and 275 AI evaluations (92% of 300 PRO limit -> CRITICAL_90 alert)
    mgr.configureOrgCapacity({
      orgId: 'org-acme-pro',
      customUsage: {
        runsUsedToday: 82,
        aiEvaluationsUsedMonth: 275,
        propertiesCount: 3,
        apiKeysCount: 3,
        membersCount: 4,
      },
    });

    mgr.trackAndEnforceAction({
      orgId: 'org-acme-pro',
      userId: 'alex-sre',
      userEmail: 'alex@acmeops.io',
      category: 'SYNTHETIC_RUN',
      action: 'TRIGGER_LIVE_GATE_RUN',
      target: 'www.prod.staging',
    });

    mgr.trackAndEnforceAction({
      orgId: 'org-acme-pro',
      userId: 'github-actions-bot',
      userEmail: 'ci-bot@acmeops.io',
      category: 'AI_VISUAL_EVAL',
      action: 'BEDROCK_NOVA_VISUAL_DIFF',
      target: 'trailhead.prod.staging',
    });

    const refreshed = mgr.ensureOrgNamespace({ orgId: 'org-acme-pro' });
    const report = buildWorkspaceConsumptionReport({
      orgId: refreshed.orgId,
      orgName: refreshed.orgName,
      planTier: refreshed.planTier,
      currentUserId: 'alex-sre',
      limits: refreshed.limits,
      usage: refreshed.usage,
      properties: refreshed.properties,
      runs: refreshed.runs,
      userSummaries: Object.values(refreshed.userSummaries),
      activityLedger: refreshed.activityLedger,
    });

    // Verify 4 Consumption Layers exist and sum to ~100% credit share
    assert.equal(report.layers.length, 4);
    assert.equal(report.layers[0].id, 'SYNTHETIC_EXECUTION');
    assert.equal(report.layers[1].id, 'VISUAL_AI_JUDGE');
    assert.equal(report.layers[2].id, 'EDGE_POP_NETWORK');
    assert.equal(report.layers[3].id, 'AUTOMATION_API_MCP');
    assert.equal(report.layers[0].used, 83);
    assert.equal(report.layers[0].includedLimit, 100);
    assert.equal(report.layers[1].used, 276);
    assert.equal(report.layers[1].includedLimit, 300);

    // Verify 0.1% pixel diff cost gate telemetry shows > 0 bypassed checks and savings
    assert.ok(report.costGateEfficiency.pixelGateBypassedCount > 0);
    assert.ok(report.costGateEfficiency.estimatedMonthlySavingsUsd > 0);

    // Verify 14-day daily trend
    assert.equal(report.dailyTrend.length, 14);
    assert.equal(report.dailyTrend[13].shortLabel, 'Today');

    // Verify site & member attributions
    assert.equal(report.siteBreakdowns.length, 3);
    assert.ok(report.memberAttributions.some((m) => m.userId === 'alex-sre' && m.isCurrentUser));
    assert.ok(
      report.memberAttributions.some(
        (m) => m.userId === 'github-actions-bot' && m.actorType === 'CI_API_TOKEN'
      )
    );

    // Verify threshold alerts caught 75%+ Daily Runs and 90%+ Monthly Visual AI Diffs
    assert.ok(report.alerts.some((a) => a.id === 'alert-daily-runs' && a.level === 'WARNING_75'));
    assert.ok(report.alerts.some((a) => a.id === 'alert-visual-ai' && a.level === 'CRITICAL_90'));
    assert.equal(report.overallHealth, 'CRITICAL_90');

    // Verify CSV export includes all layers, site attributions, and member attributions
    const csv = exportConsumptionReportCsv(report);
    assert.ok(csv.includes('SYNTHETIC_EXECUTION'));
    assert.ok(csv.includes('VISUAL_AI_JUDGE'));
    assert.ok(csv.includes('SITE_ATTRIBUTION'));
    assert.ok(csv.includes('MEMBER_ATTRIBUTION'));

    // Verify Bank-Statement-Level Double-Entry Consumption Statement & Mathematical Reconciliation
    mgr.trackAndEnforceAction({
      orgId: 'org-acme-pro',
      userId: 'cost-gate-guardian',
      userEmail: 'cost-gate@acmeops.io',
      category: 'AI_VISUAL_EVAL',
      action: 'PIXEL_GATE_ZERO_COST_WAIVER',
      target: 'www.prod.staging',
      incrementBy: 0,
      metadata: {
        costGateWaived: true,
        incrementBy: 4,
        popCode: 'IAD',
      },
    });

    const latestNs = mgr.ensureOrgNamespace({ orgId: 'org-acme-pro' });
    const statement = buildConsumptionBankStatement({
      orgId: latestNs.orgId,
      orgName: latestNs.orgName,
      planTier: latestNs.planTier,
      currentUserId: 'alex-sre',
      limits: latestNs.limits,
      usage: latestNs.usage,
      properties: latestNs.properties,
      userSummaries: Object.values(latestNs.userSummaries),
      activityLedger: latestNs.activityLedger,
    });

    // Strict double-entry accounting invariants
    assert.equal(statement.reconciled, true);
    assert.equal(statement.discrepancyCredits, 0);
    assert.equal(statement.sha256ChainVerified, true);
    assert.equal(
      statement.totalCreditsGranted - statement.totalCreditsDebited,
      statement.closingBalanceCredits
    );
    assert.ok(statement.totalCreditsWaivedByCostGate >= 8);
    assert.ok(statement.totalUsdSavedByCostGate > 0);
    assert.equal(statement.categoryReconciliations.length, 5);
    assert.ok(statement.categoryReconciliations.every((r) => r.reconciled));

    // Verify every chronological transaction's balanceBefore + creditsDelta === balanceAfter
    const chronological = [...statement.transactions].reverse();
    assert.equal(chronological[0].entryType, 'OPENING_GRANT');
    assert.equal(chronological[0].balanceBefore, 0);
    assert.equal(chronological[0].balanceAfter, statement.openingAllowanceCredits);
    for (let i = 0; i < chronological.length; i++) {
      const tx = chronological[i];
      assert.equal(tx.balanceBefore + tx.creditsDelta, tx.balanceAfter);
      if (i > 0) {
        assert.equal(tx.balanceBefore, chronological[i - 1].balanceAfter);
        assert.equal(tx.prevHash, chronological[i - 1].entryHash);
      }
    }

    const stmtCsv = exportBankStatementCsv(statement);
    assert.ok(stmtCsv.includes('STATEMENT_HEADER'));
    assert.ok(stmtCsv.includes('RECONCILIATION_PROOF'));
    assert.ok(stmtCsv.includes('OPENING_GRANT'));
    assert.ok(stmtCsv.includes('ZERO_COST_WAIVER'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


