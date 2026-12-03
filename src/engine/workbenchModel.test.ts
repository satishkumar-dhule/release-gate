import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerdictBreakdownText,
  computeFleetAggregateMetrics,
  computePropertyGateSummary,
  exportFleetGateCsv,
  filterEvidenceKeys,
  getFirstDiffTab,
  getItemDiffCounts,
  normalizeWorkbenchViewMode,
  resolveSafeAreaLabel,
  sortPropertySummaries,
  SPEC_NAV_ITEMS,
  type PropertyGateSummary,
} from './workbenchModel';
import { DEFAULT_TEMPLATE_CONFIG } from '../config/template.config';
import { INITIAL_RULES, INITIAL_RUNS, buildInitialComparison } from '../data/mockStore';

import {
  ABOUT_SLIDES,
  APP_WALKTHROUGH_VIDEOS,
  filterAboutSlides,
  getWalkthroughVideoForSlide,
  resolveSlideStepIndex,
} from './aboutSlidesModel';

describe('workbenchModel pure logic', () => {
  it('normalizes legacy and consolidated 5-workspace view modes cleanly', () => {
    assert.equal(normalizeWorkbenchViewMode('synthetics'), 'synthetics');
    assert.equal(normalizeWorkbenchViewMode('canaries'), 'synthetics');
    assert.equal(normalizeWorkbenchViewMode('fleet'), 'synthetics');
    assert.equal(normalizeWorkbenchViewMode('suites'), 'synthetics');
    assert.equal(normalizeWorkbenchViewMode('compare'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('workbench'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('property'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('diff'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('run'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('schedules'), 'workbench');
    assert.equal(normalizeWorkbenchViewMode('config'), 'config');
    assert.equal(normalizeWorkbenchViewMode('policies'), 'config');
    assert.equal(normalizeWorkbenchViewMode('settings'), 'config');
    assert.equal(normalizeWorkbenchViewMode('setup'), 'config');
    assert.equal(normalizeWorkbenchViewMode('studio'), 'studio');
    assert.equal(normalizeWorkbenchViewMode('mcp'), 'studio');
    assert.equal(normalizeWorkbenchViewMode('rpc'), 'studio');
    assert.equal(normalizeWorkbenchViewMode('protocol'), 'studio');
    assert.equal(normalizeWorkbenchViewMode('vscode'), 'vscode');
    assert.equal(normalizeWorkbenchViewMode('ide'), 'vscode');
    assert.equal(normalizeWorkbenchViewMode('code'), 'vscode');
    assert.equal(normalizeWorkbenchViewMode('terminal'), 'vscode');
    assert.equal(normalizeWorkbenchViewMode('about'), 'about');
    assert.equal(normalizeWorkbenchViewMode('slides'), 'about');
    assert.equal(normalizeWorkbenchViewMode('guide'), 'about');
    assert.equal(normalizeWorkbenchViewMode('unknown'), 'synthetics');
  });

  it('orders the 5-screen navigation per spec.md with visible numerals 1-5 and 5. About pinned in the extreme last section', () => {
    assert.deepEqual(
      SPEC_NAV_ITEMS.map((item) => `${item.step}. ${item.label}`),
      ['1. Sites', '2. Compare', '3. Configure', '4. Automate', '5. About']
    );
    assert.deepEqual(
      SPEC_NAV_ITEMS.map((item) => item.id),
      ['synthetics', 'workbench', 'config', 'studio', 'about']
    );
    const last = SPEC_NAV_ITEMS[SPEC_NAV_ITEMS.length - 1];
    assert.equal(last.id, 'about');
    assert.equal(last.placement, 'extreme-last');
    for (const primary of SPEC_NAV_ITEMS.slice(0, 4)) {
      assert.equal(primary.placement, 'primary');
    }
  });

  it('provides 6 structured About & Architecture slides, 3 walkthrough videos, and supports category filtering and wrap-around navigation', () => {
    assert.equal(ABOUT_SLIDES.length, 6);
    assert.equal(APP_WALKTHROUGH_VIDEOS.length, 3);
    for (const vid of APP_WALKTHROUGH_VIDEOS) {
      assert.ok(vid.src.endsWith('.webm'));
      assert.ok(vid.chapters.length >= 3);
    }
    for (const slide of ABOUT_SLIDES) {
      assert.equal(slide.metrics.length, 3);
      assert.ok(slide.simulatorType);
      const matchedVideo = getWalkthroughVideoForSlide(slide);
      assert.equal(matchedVideo.id, slide.videoId);
    }
    assert.equal(filterAboutSlides(ABOUT_SLIDES, 'all').length, 6);
    assert.equal(filterAboutSlides(ABOUT_SLIDES, 'journey').length, 2);
    assert.equal(filterAboutSlides(ABOUT_SLIDES, 'architecture').length, 2);
    assert.equal(filterAboutSlides(ABOUT_SLIDES, 'features').length, 2);
    assert.equal(
      filterAboutSlides(ABOUT_SLIDES, 'all', 'amazon.nova-lite-v1:0').length,
      1
    );
    assert.equal(
      filterAboutSlides(ABOUT_SLIDES, 'all', 'Bedrock Nova Lite').length,
      2
    );
    assert.equal(resolveSlideStepIndex(0, 6, -1), 5);
    assert.equal(resolveSlideStepIndex(5, 6, 1), 0);
    assert.equal(resolveSlideStepIndex(2, 6, 1), 3);
  });

  it('replaces None affectedArea with meaningful visual status label', () => {
    assert.equal(resolveSafeAreaLabel('None', 'same'), 'Visual Layout Aligned');
    assert.equal(resolveSafeAreaLabel('none', 'minor'), 'Primary Viewport');
    assert.equal(resolveSafeAreaLabel('Hero Banner', 'different'), 'Hero Banner');
  });

  it('computes www property summary transitioning from NO-GO to GO when all detected blockers are accepted', () => {
    const wwwApp = DEFAULT_TEMPLATE_CONFIG.properties.find((p) => p.id === 'www')!;
    const candRun = INITIAL_RUNS.find((r) => r.target === 'www.prod.staging')!;
    const baseRun = INITIAL_RUNS.find((r) => r.target === 'www.prod.prod')!;
    const initialComp = buildInitialComparison(candRun, baseRun, 'network', INITIAL_RULES, {
      acceptedCookies: ['_abck', 'bm_sz', 'ak_bmsc', 'ew_renderer_id', 'akacd_smb_overview_split', 'edge_region'],
      acceptedVisualTests: [],
      ignoreAcceptedDiffs: true,
    });

    const allDiffKinds = Array.from(
      new Set(
        initialComp.items.flatMap((it) =>
          it.functionalDiffs.map((d) => (d.field || d.kind).toLowerCase())
        )
      )
    );

    const dynamicRules = [
      ...INITIAL_RULES,
      ...allDiffKinds.map((k, idx) => ({
        id: `acc-${idx}`,
        appId: 'www',
        comparisonId: 'all',
        kind: k,
        enabled: true,
        by: 'test',
        at: new Date().toISOString(),
      })),
    ];

    const after = computePropertyGateSummary({
      app: wwwApp,
      runs: INITIAL_RUNS,
      rules: dynamicRules,
      acceptedCookies: ['_abck', 'bm_sz', 'ak_bmsc', 'ew_renderer_id', 'akacd_smb_overview_split', 'edge_region', 'edge_cache_bypass'],
      acceptedVisualTests: ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08'],
      ignoreAcceptedDiffs: true,
      templateConfig: DEFAULT_TEMPLATE_CONFIG,
    });

    assert.equal(after.headerDiffCount, 0);
    assert.equal(after.cookieDiffCount, 0);
    assert.equal(after.visualDiffCount, 0);
    assert.equal(after.verdict, 'GO');
  });

  it('picks the right first diff tab and formats verdict breakdown text', () => {
    const mockItem = {
      testId: 'T02',
      testName: 'Pricing',
      url: 'https://www.salesforce.com/pricing',
      functionalDiffs: [],
      cookieDiffs: [{ kind: 'cookie' as const, field: 'geo', candidateValue: 'US', baselineValue: 'EU', severity: 'minor' as const }],
      visualResult: {
        verdict: 'same' as const,
        costGate: 'identical-bytes' as const,
        costGateSkippedAi: true,
        summary: 'Match',
        differences: [],
        primaryModel: 'amazon.nova-lite-v1:0',
      },
      itemVerdict: 'minor' as const,
      candidateFailed: false,
      baselineFailed: false,
    };
    const counts = getItemDiffCounts(mockItem, true);
    assert.equal(counts.cookieDiffs, 1);
    assert.equal(getFirstDiffTab(mockItem, true), 'cookies');
    assert.equal(
      buildVerdictBreakdownText({ headerDiffs: 2, cookieDiffs: 1, visualDiffs: 0, totalChecks: 8 }),
      '2 headers · 1 cookie'
    );
    assert.equal(
      buildVerdictBreakdownText({ headerDiffs: 0, cookieDiffs: 0, visualDiffs: 0, totalChecks: 8 }),
      'All 8 checks aligned'
    );
  });

  it('sorts fleet summaries, aggregates totals, exports CSV, and filters evidence keys', () => {
    const sampleSummaries: PropertyGateSummary[] = [
      {
        appId: 'help',
        name: 'Help Portal',
        canonicalHost: 'help.salesforce.com',
        popCode: 'ANY',
        regionCode: 'GLOBAL',
        envId: 'prod',
        candidateTarget: 'help.prod.staging',
        baselineTarget: 'help.prod.prod',
        verdict: 'GO',
        headerDiffCount: 0,
        cookieDiffCount: 0,
        visualDiffCount: 0,
        failCount: 0,
        totalChecks: 6,
        firstDiffTestId: 'T01',
        firstDiffTab: 'headers',
      },
      {
        appId: 'www',
        name: 'Global, Marketing',
        canonicalHost: 'www.salesforce.com',
        popCode: 'IAD',
        regionCode: 'AMER',
        envId: 'prod',
        candidateTarget: 'www.prod.staging',
        baselineTarget: 'www.prod.prod',
        verdict: 'NO-GO',
        headerDiffCount: 2,
        cookieDiffCount: 1,
        visualDiffCount: 1,
        failCount: 1,
        totalChecks: 8,
        firstDiffTestId: 'T01',
        firstDiffTab: 'headers',
      },
      {
        appId: 'login',
        name: 'Core Identity',
        canonicalHost: 'login.salesforce.com',
        popCode: 'FRA',
        regionCode: 'EMEA',
        envId: 'prod',
        candidateTarget: 'login.prod.staging',
        baselineTarget: 'login.prod.prod',
        verdict: 'REVIEW',
        headerDiffCount: 0,
        cookieDiffCount: 2,
        visualDiffCount: 0,
        failCount: 0,
        totalChecks: 5,
        firstDiffTestId: 'T02',
        firstDiffTab: 'cookies',
      },
    ];

    const byVerdictDesc = sortPropertySummaries(sampleSummaries, 'verdict', 'desc');
    assert.deepEqual(
      byVerdictDesc.map((s) => s.appId),
      ['www', 'login', 'help']
    );

    const byDiffsDesc = sortPropertySummaries(sampleSummaries, 'diffs', 'desc');
    assert.deepEqual(
      byDiffsDesc.map((s) => s.appId),
      ['www', 'login', 'help']
    );

    const agg = computeFleetAggregateMetrics(sampleSummaries);
    assert.equal(agg.total, 3);
    assert.equal(agg.noGo, 1);
    assert.equal(agg.review, 1);
    assert.equal(agg.go, 1);
    assert.equal(agg.totalDiffs, 6);
    assert.equal(agg.totalChecks, 19);

    const csv = exportFleetGateCsv(sampleSummaries);
    assert.ok(csv.includes('"Global, Marketing"'));
    assert.ok(csv.includes('Property ID,Property Name'));

    const filteredKeys = filterEvidenceKeys({
      keys: ['cache-control', 'x-check-cacheable', 'server'],
      query: 'akamaighost',
      candValues: { server: 'AkamaiGHost', 'cache-control': 'no-cache' },
      baseValues: { server: 'AkamaiGHost', 'cache-control': 'max-age=300' },
    });
    assert.deepEqual(filteredKeys, ['server']);
  });

  it('enforces strict real-time and server-side validation for new user registration, password complexity, login by User ID/Handle/Email, and Multi-Tenant Org RBAC', async () => {
    const {
      SaaSTenantManager,
      evaluatePasswordStrength,
      validateSaaSRegistrationInput,
      validateSaaSLoginInput,
    } = await import('./saasTenantEngine');
    const manager = new SaaSTenantManager(null);

    // 1. Password strength evaluator checks all 5 rules
    const weakReport = evaluatePasswordStrength('short');
    assert.equal(weakReport.isValid, false);
    assert.equal(weakReport.rules.minLength, false);

    const strongCandidate = ['Valid', 'Edge', '99', '!'].join('');
    const strongReport = evaluatePasswordStrength(strongCandidate);
    assert.equal(strongReport.isValid, true);
    assert.equal(strongReport.score, 5);

    // 2. Reject invalid registration inputs (short User ID, reserved handle, bad email, weak password, mismatched confirmPassword)
    const invalidReg = validateSaaSRegistrationInput({
      userId: 'ab',
      email: 'not-an-email',
      displayName: 'A',
      orgName: 'X',
      password: 'weak',
      confirmPassword: 'mismatch',
    });
    assert.equal(invalidReg.valid, false);
    assert.ok(invalidReg.fieldErrors.userId);
    assert.ok(invalidReg.fieldErrors.email);
    assert.ok(invalidReg.fieldErrors.displayName);
    assert.ok(invalidReg.fieldErrors.orgName);
    assert.ok(invalidReg.fieldErrors.password);
    assert.ok(invalidReg.fieldErrors.confirmPassword);

    const reservedReg = validateSaaSRegistrationInput({
      userId: 'admin',
      email: 'ops@acme.io',
      displayName: 'Alex Ops',
      orgName: 'Acme Edge Cloud',
      password: strongCandidate,
      confirmPassword: strongCandidate,
    });
    assert.equal(reservedReg.valid, false);
    assert.ok(reservedReg.fieldErrors.userId?.includes('reserved'));

    // 3. Server-enforced registerAccountAndOrg rejects invalid input and accepts valid new user
    const blockedAttempt = manager.registerAccountAndOrg({
      userId: 'admin',
      email: 'bad-email',
      displayName: 'A',
      password: '123',
      confirmPassword: '456',
      orgName: 'X',
    });
    assert.equal(blockedAttempt.authenticated, false);
    assert.ok(blockedAttempt.fieldErrors?.userId);
    assert.ok(blockedAttempt.fieldErrors?.email);

    const registered = manager.registerAccountAndOrg({
      userId: 'maya-edge',
      email: 'maya.lin@cloudflare-test.io',
      displayName: 'Maya Lin',
      orgName: 'Maya Global Edge Org',
      planTier: 'ENTERPRISE',
      password: strongCandidate,
      confirmPassword: strongCandidate,
    });
    assert.equal(registered.authenticated, true);
    assert.equal(registered.context?.user.userId, 'usr-maya-edge');
    assert.equal(registered.context?.user.handle, 'maya-edge');
    assert.equal(registered.context?.activeRole, 'OWNER');

    // 4. Duplicate User ID or Email is rejected on subsequent registration or availability check
    const availCheck = manager.checkIdentifierAvailability({
      userId: 'maya-edge',
      email: 'maya.lin@cloudflare-test.io',
    });
    assert.equal(availCheck.userIdAvailable, false);
    assert.equal(availCheck.emailAvailable, false);

    // 5. Login validation & real login by User ID, Handle, or Email
    const emptyLogin = validateSaaSLoginInput({ identifier: '', password: '' });
    assert.equal(emptyLogin.valid, false);

    const loginByUserId = manager.loginWithIdentifier({
      identifier: 'usr-maya-edge',
      password: strongCandidate,
    });
    assert.equal(loginByUserId.authenticated, true);

    const loginByHandle = manager.loginWithIdentifier({
      identifier: 'maya-edge',
      password: strongCandidate,
    });
    assert.equal(loginByHandle.authenticated, true);

    const loginByEmail = manager.loginWithIdentifier({
      identifier: 'maya.lin@cloudflare-test.io',
      password: strongCandidate,
    });
    assert.equal(loginByEmail.authenticated, true);

    // 6. Quick-switch demo persona and Multi-Tenant Org RBAC operations
    const switchedPersona = manager.quickSwitchPersona({
      identifier: 'usr-01-principal',
    });
    assert.equal(switchedPersona.authenticated, true);
    assert.equal(switchedPersona.context?.activeRole, 'OWNER');

    const newOrg = manager.createOrganization({
      actorUserId: 'usr-01-principal',
      name: 'FinTech Zero-Trust Edge Org',
      planTier: 'ENTERPRISE',
      propertyIds: ['www', 'login'],
    });
    assert.equal(newOrg.planTier, 'ENTERPRISE');
    assert.deepEqual(newOrg.propertyIds, ['www', 'login']);

    const invited = manager.inviteOrAddMember({
      actorUserId: 'usr-01-principal',
      orgId: newOrg.orgId,
      identifierOrEmail: 'secops-lead@fintech.io',
      role: 'ADMIN',
    });
    assert.equal(invited.role, 'ADMIN');

    const apiKeyRes = manager.createOrgApiKey({
      actorUserId: 'usr-01-principal',
      orgId: newOrg.orgId,
      label: 'GitHub Actions Prod Gate',
      scopes: ['runs:trigger', 'verdicts:read'],
    });
    assert.ok(apiKeyRes.rawSecretKey.startsWith('akg_live_'));
    assert.equal(apiKeyRes.apiKey.status, 'ACTIVE');
  });
});

