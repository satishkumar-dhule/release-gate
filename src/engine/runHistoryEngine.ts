import {
  AcceptedRule,
  AppConfig,
  ComparisonKind,
  OverallVerdict,
  RunRecord,
} from './types';
import {
  APPS,
  BuildComparisonOptions,
  INITIAL_RULES,
  buildInitialComparison,
} from '../data/mockStore';

export type HistoricalComparisonCategory =
  | 'cross-env'
  | 'run-over-run'
  | 'pinned-baseline'
  | 'custom-pair';

export interface RunHistoryMetrics {
  run: RunRecord;
  sequenceNumber: number;
  isLatestForTarget: boolean;
  predecessorRunKey: string | null;
  pairedOppositeNetworkRunKey: string | null;
  popCode: string;
  edgeIp: string;
  avgDurationMs: number;
  p95DurationMs: number;
  passRatePct: number;
  httpErrorCount: number;
}

export interface ComparisonHistoryEntry {
  id: string;
  appId: string;
  appName: string;
  category: HistoricalComparisonCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  kind: ComparisonKind;
  candidateRun: RunRecord;
  baselineRun: RunRecord;
  candidateTarget: string;
  baselineTarget: string;
  candidateRunKey: string;
  baselineRunKey: string;
  comparedAt: string;
  popCode: string;
  headlineVerdict: OverallVerdict;
  headerDiffCount: number;
  cookieDiffCount: number;
  visualDiffCount: number;
  totalDiffCount: number;
  totalChecks: number;
  passedOnCandidate: number;
  p95CandidateMs: number;
  p95BaselineMs: number;
  latencyDeltaMs: number;
  isPinnedBaseline: boolean;
  isActiveInWorkbench: boolean;
  topDiffTestIds: string[];
}

export interface SavedComparisonPairInput {
  id?: string;
  appId: string;
  candidateTarget: string;
  baselineTarget: string;
  candidateRunKey: string;
  baselineRunKey: string;
  comparedAt: string;
  label?: string;
  category?: HistoricalComparisonCategory;
}

function computePercentileMs(durations: number[], percentile: number): number {
  if (durations.length === 0) return 0;
  const sorted = [...durations].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[idx]);
}

function extractRunPopCode(run: RunRecord): string {
  if (run.executionPop?.popCode) return run.executionPop.popCode;
  if (run.executionPop?.stagingPopCode) return run.executionPop.stagingPopCode;
  const firstSummaryPop = run.results[0]?.httpFlowSummary?.executionPopCode;
  if (firstSummaryPop) return firstSummaryPop;
  return 'IAD';
}

function extractRunEdgeIp(run: RunRecord): string {
  if (run.network === 'staging' && run.executionPop?.stagingEdgeIp) {
    return run.executionPop.stagingEdgeIp;
  }
  if (run.network === 'prod' && run.executionPop?.prodEdgeIp) {
    return run.executionPop.prodEdgeIp;
  }
  const firstIp =
    run.results[0]?.stagingEdgeIp ||
    run.results[0]?.httpFlowSummary?.resolvedEdgeIp;
  if (firstIp) return firstIp;
  return run.network === 'staging' ? '23.48.201.18' : '23.212.251.15';
}

/**
 * Enriches raw RunRecord items with chronological sequence numbers, latency percentiles,
 * predecessor run references (for 1-click Run-over-Run diffs), and opposite-network pairs.
 */
export function buildRunHistoryCatalog(runs: RunRecord[]): RunHistoryMetrics[] {
  // Group runs by target in chronological order (oldest -> newest) to assign sequence numbers
  const byTarget = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const list = byTarget.get(r.target) || [];
    list.push(r);
    byTarget.set(r.target, list);
  }

  const sequenceByKey = new Map<string, number>();
  const latestKeyByTarget = new Map<string, string>();
  const predecessorByKey = new Map<string, string | null>();

  for (const [target, targetRuns] of byTarget.entries()) {
    // Sort newest first based on startTime, preserving array order when timestamps tie
    const newestFirst = [...targetRuns].sort(
      (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
    );
    if (newestFirst[0]) {
      latestKeyByTarget.set(target, newestFirst[0].key);
    }
    const total = newestFirst.length;
    newestFirst.forEach((r, idx) => {
      sequenceByKey.set(r.key, total - idx);
      const olderRun = newestFirst[idx + 1];
      predecessorByKey.set(r.key, olderRun ? olderRun.key : null);
    });
  }

  // Sort overall runs newest first
  const sortedRuns = [...runs].sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  );

  return sortedRuns.map((run) => {
    const durations = run.results.map((r) => r.durationMs || 0).filter((d) => d > 0);
    const avgDurationMs =
      durations.length > 0
        ? Math.round(durations.reduce((acc, v) => acc + v, 0) / durations.length)
        : 0;
    const p95DurationMs = computePercentileMs(durations, 95);
    const total = Math.max(1, run.totalTests || run.results.length || 1);
    const passed = run.passedTests ?? run.results.filter((r) => r.pass).length;
    const passRatePct = Math.round((passed / total) * 100);
    const httpErrorCount = run.results.filter((r) => r.actualStatus >= 400).length;

    const oppositeNet = run.network === 'staging' ? 'prod' : 'staging';
    const oppositeTarget = `${run.appId}.${run.envId}.${oppositeNet}`;
    const oppositeRuns = byTarget.get(oppositeTarget) || [];
    const pairedOppositeNetworkRunKey = oppositeRuns[0]?.key || null;

    return {
      run,
      sequenceNumber: sequenceByKey.get(run.key) || 1,
      isLatestForTarget: latestKeyByTarget.get(run.target) === run.key,
      predecessorRunKey: predecessorByKey.get(run.key) ?? null,
      pairedOppositeNetworkRunKey,
      popCode: extractRunPopCode(run),
      edgeIp: extractRunEdgeIp(run),
      avgDurationMs,
      p95DurationMs,
      passRatePct,
      httpErrorCount,
    };
  });
}

/**
 * Builds a comprehensive, deduplicated catalog of previous & available comparisons
 * across cross-environment pairs, run-over-run regressions on the same target,
 * pinned baselines, and user-recorded comparison sessions.
 */
export function buildComparisonHistoryCatalog(params: {
  runs: RunRecord[];
  apps?: AppConfig[];
  rules?: AcceptedRule[];
  options?: BuildComparisonOptions;
  savedPairs?: SavedComparisonPairInput[];
  activeCandidateRunKey?: string;
  activeBaselineRunKey?: string;
}): ComparisonHistoryEntry[] {
  const {
    runs,
    apps = APPS,
    rules = INITIAL_RULES,
    options = {},
    savedPairs = [],
    activeCandidateRunKey,
    activeBaselineRunKey,
  } = params;

  const runByKey = new Map<string, RunRecord>();
  for (const r of runs) {
    runByKey.set(r.key, r);
  }

  const appNameById = new Map<string, string>();
  for (const app of apps) {
    appNameById.set(app.id, app.name);
  }

  interface CandidatePairSpec {
    id: string;
    category: HistoricalComparisonCategory;
    categoryLabel: string;
    title: string;
    subtitle: string;
    candRun: RunRecord;
    baseRun: RunRecord;
    comparedAt: string;
  }

  const specs: CandidatePairSpec[] = [];
  const seenPairKeys = new Set<string>();

  const pushSpec = (spec: CandidatePairSpec) => {
    if (spec.candRun.key === spec.baseRun.key) return;
    const dedupeKey = `${spec.candRun.key}::${spec.baseRun.key}`;
    if (seenPairKeys.has(dedupeKey)) return;
    seenPairKeys.add(dedupeKey);
    specs.push(spec);
  };

  // 1. User-saved / explicitly triggered comparison pairs first
  for (const saved of savedPairs) {
    const candRun = runByKey.get(saved.candidateRunKey);
    const baseRun = runByKey.get(saved.baselineRunKey);
    if (!candRun || !baseRun) continue;
    const isSameTarget = candRun.target === baseRun.target;
    const category: HistoricalComparisonCategory =
      saved.category || (isSameTarget ? 'run-over-run' : 'cross-env');
    const categoryLabel =
      category === 'run-over-run'
        ? 'Run-over-Run'
        : category === 'pinned-baseline'
        ? 'Pinned Baseline'
        : category === 'custom-pair'
        ? 'Custom Comparison'
        : 'Cross-Env Diff';

    pushSpec({
      id: saved.id || `cmp-${candRun.key}-vs-${baseRun.key}`,
      category,
      categoryLabel,
      title:
        saved.label ||
        (isSameTarget
          ? `${candRun.target}: ${candRun.label || candRun.key} vs ${baseRun.label || baseRun.key}`
          : `${candRun.target} ↔ ${baseRun.target}`),
      subtitle: `${candRun.label || candRun.key} compared against ${baseRun.label || baseRun.key}`,
      candRun,
      baseRun,
      comparedAt: saved.comparedAt || candRun.startTime,
    });
  }

  // 2. Group runs by appId & target to synthesize standard Cross-Env and Run-over-Run history
  const runsByTarget = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const list = runsByTarget.get(r.target) || [];
    list.push(r);
    runsByTarget.set(r.target, list);
  }
  for (const [t, list] of runsByTarget.entries()) {
    list.sort(
      (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
    );
    runsByTarget.set(t, list);
  }

  for (const app of apps) {
    for (const env of app.envs) {
      const stgTarget = `${app.id}.${env.id}.staging`;
      const prdTarget = `${app.id}.${env.id}.prod`;
      const stgRuns = runsByTarget.get(stgTarget) || [];
      const prdRuns = runsByTarget.get(prdTarget) || [];

      // 2A. Cross-Env pairs aligned by generation (Latest Staging vs Latest Prod, Previous Staging vs Previous Prod, etc.)
      const pairCount = Math.min(stgRuns.length, prdRuns.length);
      for (let i = 0; i < pairCount; i++) {
        const sRun = stgRuns[i];
        const pRun = prdRuns[i];
        const isLatestPair = i === 0;
        pushSpec({
          id: `cmp-cross-${sRun.key}-vs-${pRun.key}`,
          category: 'cross-env',
          categoryLabel: isLatestPair ? 'Latest Cross-Env' : `Historical Cross-Env #${pairCount - i}`,
          title: `${app.name} (${env.id.toUpperCase()}): Staging ↔ Production`,
          subtitle: `${sRun.label || sRun.key} vs ${pRun.label || pRun.key}`,
          candRun: sRun,
          baseRun: pRun,
          comparedAt:
            new Date(sRun.startTime).getTime() >= new Date(pRun.startTime).getTime()
              ? sRun.startTime
              : pRun.startTime,
        });
      }

      // 2B. If user triggered extra Staging runs beyond pairCount, pair each newer staging run against latest Prod baseline
      if (stgRuns.length > pairCount && prdRuns[0]) {
        for (let i = 0; i < stgRuns.length; i++) {
          const sRun = stgRuns[i];
          const pRun = prdRuns[0];
          pushSpec({
            id: `cmp-pinned-${sRun.key}-vs-${pRun.key}`,
            category: 'pinned-baseline',
            categoryLabel: 'Staging vs Prod Baseline',
            title: `${app.name}: ${sRun.label || 'Staging Run'} ↔ Prod Baseline`,
            subtitle: `${sRun.label || sRun.key} vs ${pRun.label || pRun.key}`,
            candRun: sRun,
            baseRun: pRun,
            comparedAt: sRun.startTime,
          });
        }
      }

      // 2C. Run-over-Run regressions on Staging (Run #N vs Run #N-1)
      for (let i = 0; i < stgRuns.length - 1; i++) {
        const newer = stgRuns[i];
        const older = stgRuns[i + 1];
        pushSpec({
          id: `cmp-ror-${newer.key}-vs-${older.key}`,
          category: 'run-over-run',
          categoryLabel: 'Run-over-Run (Staging)',
          title: `${app.name} Staging: ${newer.label || 'Newer Run'} vs ${older.label || 'Previous Run'}`,
          subtitle: `Same-target regression check on ${stgTarget}`,
          candRun: newer,
          baseRun: older,
          comparedAt: newer.startTime,
        });
      }

      // 2D. Run-over-Run regressions on Production (Run #N vs Run #N-1)
      for (let i = 0; i < prdRuns.length - 1; i++) {
        const newer = prdRuns[i];
        const older = prdRuns[i + 1];
        pushSpec({
          id: `cmp-ror-${newer.key}-vs-${older.key}`,
          category: 'run-over-run',
          categoryLabel: 'Run-over-Run (Prod)',
          title: `${app.name} Prod: ${newer.label || 'Newer Run'} vs ${older.label || 'Previous Run'}`,
          subtitle: `Same-target regression check on ${prdTarget}`,
          candRun: newer,
          baseRun: older,
          comparedAt: newer.startTime,
        });
      }
    }

    // 2E. Cross-tier comparisons if property has multiple envs (e.g. UAT vs Prod)
    if (app.envs.length >= 2) {
      const primaryEnv = app.envs[0];
      const secondaryEnv = app.envs[1];
      const uatStg = (runsByTarget.get(`${app.id}.${secondaryEnv.id}.staging`) || [])[0];
      const prodPrd = (runsByTarget.get(`${app.id}.${primaryEnv.id}.prod`) || [])[0];
      if (uatStg && prodPrd) {
        pushSpec({
          id: `cmp-tier-${uatStg.key}-vs-${prodPrd.key}`,
          category: 'cross-env',
          categoryLabel: 'Cross-Tier Diff',
          title: `${app.name}: ${secondaryEnv.name} ↔ ${primaryEnv.name}`,
          subtitle: `${uatStg.target} (${uatStg.label || uatStg.key}) vs ${prodPrd.target} (${prodPrd.label || prodPrd.key})`,
          candRun: uatStg,
          baseRun: prodPrd,
          comparedAt: uatStg.startTime,
        });
      }
    }
  }

  const ignoreAccepted = options.ignoreAcceptedDiffs ?? true;

  const entries: ComparisonHistoryEntry[] = specs.map((spec) => {
    const kind: ComparisonKind =
      spec.candRun.envId === spec.baseRun.envId &&
      spec.candRun.network !== spec.baseRun.network
        ? 'network'
        : 'env';

    const comp = buildInitialComparison(
      spec.candRun,
      spec.baseRun,
      kind,
      rules,
      {
        ...options,
        apps,
      }
    );

    let headerDiffCount = 0;
    let cookieDiffCount = 0;
    let visualDiffCount = 0;
    const diffTestIds: string[] = [];

    for (const item of comp.items) {
      const hCount = item.functionalDiffs.filter((d) =>
        ignoreAccepted ? !d.accepted : true
      ).length;
      const cCount = (item.cookieDiffs || []).filter((d) =>
        ignoreAccepted ? !d.accepted : true
      ).length;
      const vActive =
        item.visualResult &&
        (item.visualResult.verdict === 'different' ||
          item.visualResult.verdict === 'minor') &&
        !(
          ignoreAccepted &&
          options.acceptedVisualTests?.includes(item.testId)
        );

      headerDiffCount += hCount;
      cookieDiffCount += cCount;
      if (vActive) visualDiffCount += 1;
      if (hCount > 0 || cCount > 0 || vActive || item.candidateFailed) {
        diffTestIds.push(item.testId);
      }
    }

    const candDurations = spec.candRun.results
      .map((r) => r.durationMs || 0)
      .filter((d) => d > 0);
    const baseDurations = spec.baseRun.results
      .map((r) => r.durationMs || 0)
      .filter((d) => d > 0);
    const p95CandidateMs = computePercentileMs(candDurations, 95);
    const p95BaselineMs = computePercentileMs(baseDurations, 95);

    const isActiveInWorkbench =
      spec.candRun.key === activeCandidateRunKey &&
      spec.baseRun.key === activeBaselineRunKey;

    return {
      id: spec.id,
      appId: spec.candRun.appId,
      appName: appNameById.get(spec.candRun.appId) || spec.candRun.appId,
      category: spec.category,
      categoryLabel: spec.categoryLabel,
      title: spec.title,
      subtitle: spec.subtitle,
      kind,
      candidateRun: spec.candRun,
      baselineRun: spec.baseRun,
      candidateTarget: spec.candRun.target,
      baselineTarget: spec.baseRun.target,
      candidateRunKey: spec.candRun.key,
      baselineRunKey: spec.baseRun.key,
      comparedAt: spec.comparedAt,
      popCode: extractRunPopCode(spec.candRun),
      headlineVerdict: comp.headlineVerdict,
      headerDiffCount,
      cookieDiffCount,
      visualDiffCount,
      totalDiffCount: headerDiffCount + cookieDiffCount + visualDiffCount,
      totalChecks: comp.items.length,
      passedOnCandidate:
        spec.candRun.passedTests ??
        spec.candRun.results.filter((r) => r.pass).length,
      p95CandidateMs,
      p95BaselineMs,
      latencyDeltaMs: p95CandidateMs - p95BaselineMs,
      isPinnedBaseline: Boolean(spec.baseRun.pinnedAsBaseline),
      isActiveInWorkbench,
      topDiffTestIds: diffTestIds.slice(0, 5),
    };
  });

  // Sort active comparison first, then newest comparedAt first
  return entries.sort((a, b) => {
    if (a.isActiveInWorkbench && !b.isActiveInWorkbench) return -1;
    if (!a.isActiveInWorkbench && b.isActiveInWorkbench) return 1;
    return new Date(b.comparedAt).getTime() - new Date(a.comparedAt).getTime();
  });
}

export function filterComparisonHistory(
  entries: ComparisonHistoryEntry[],
  filters: {
    appId?: string | 'ALL';
    category?: HistoricalComparisonCategory | 'ALL';
    verdict?: OverallVerdict | 'ALL';
    query?: string;
  }
): ComparisonHistoryEntry[] {
  const q = (filters.query || '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (filters.appId && filters.appId !== 'ALL' && entry.appId !== filters.appId) {
      return false;
    }
    if (
      filters.category &&
      filters.category !== 'ALL' &&
      entry.category !== filters.category
    ) {
      return false;
    }
    if (
      filters.verdict &&
      filters.verdict !== 'ALL' &&
      entry.headlineVerdict !== filters.verdict
    ) {
      return false;
    }
    if (q) {
      const hay = `${entry.title} ${entry.subtitle} ${entry.appId} ${entry.appName} ${entry.candidateTarget} ${entry.baselineTarget} ${entry.candidateRunKey} ${entry.baselineRunKey} ${entry.popCode} ${entry.categoryLabel} ${entry.headlineVerdict}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filterRunHistory(
  entries: RunHistoryMetrics[],
  filters: {
    appId?: string | 'ALL';
    network?: 'staging' | 'prod' | 'ALL';
    query?: string;
  }
): RunHistoryMetrics[] {
  const q = (filters.query || '').trim().toLowerCase();
  return entries.filter((item) => {
    const { run } = item;
    if (filters.appId && filters.appId !== 'ALL' && run.appId !== filters.appId) {
      return false;
    }
    if (
      filters.network &&
      filters.network !== 'ALL' &&
      run.network !== filters.network
    ) {
      return false;
    }
    if (q) {
      const hay = `${run.key} ${run.label || ''} ${run.target} ${run.appId} ${run.envId} ${run.network} ${item.popCode} ${item.edgeIp} ${run.by}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function exportComparisonHistoryCsv(
  entries: ComparisonHistoryEntry[]
): string {
  const headers = [
    'Comparison_ID',
    'App_ID',
    'Category',
    'Verdict',
    'Candidate_Target',
    'Candidate_Run_Key',
    'Candidate_Label',
    'Baseline_Target',
    'Baseline_Run_Key',
    'Baseline_Label',
    'PoP',
    'Header_Diffs',
    'Cookie_Diffs',
    'Visual_Diffs',
    'Total_Checks',
    'P95_Candidate_Ms',
    'P95_Baseline_Ms',
    'Latency_Delta_Ms',
    'Compared_At',
  ];

  const escapeCsv = (val: string | number | boolean) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = entries.map((e) =>
    [
      e.id,
      e.appId,
      e.categoryLabel,
      e.headlineVerdict,
      e.candidateTarget,
      e.candidateRunKey,
      e.candidateRun.label || e.candidateRunKey,
      e.baselineTarget,
      e.baselineRunKey,
      e.baselineRun.label || e.baselineRunKey,
      e.popCode,
      e.headerDiffCount,
      e.cookieDiffCount,
      e.visualDiffCount,
      e.totalChecks,
      e.p95CandidateMs,
      e.p95BaselineMs,
      e.latencyDeltaMs,
      e.comparedAt,
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
