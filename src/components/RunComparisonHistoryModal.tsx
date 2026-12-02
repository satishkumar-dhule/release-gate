import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Check,
  Download,
  GitCompareArrows,
  History,
  Maximize2,
  Minimize2,
  Play,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AcceptedRule,
  AppConfig,
  OverallVerdict,
  RunRecord,
} from '../engine/types';
import { BuildComparisonOptions } from '../data/mockStore';
import {
  ComparisonHistoryEntry,
  HistoricalComparisonCategory,
  SavedComparisonPairInput,
  buildComparisonHistoryCatalog,
  buildRunHistoryCatalog,
  exportComparisonHistoryCsv,
  filterComparisonHistory,
  filterRunHistory,
} from '../engine/runHistoryEngine';

export interface RunComparisonHistoryModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'comparisons' | 'runs';
  activeAppId: string;
  apps: AppConfig[];
  runs: RunRecord[];
  acceptedRules: AcceptedRule[];
  comparisonOptions?: BuildComparisonOptions;
  savedPairs: SavedComparisonPairInput[];
  activeCandidateRunKey: string;
  activeBaselineRunKey: string;
  onLoadComparison: (params: {
    appId: string;
    candidateTarget: string;
    baselineTarget: string;
    candidateRunKey: string;
    baselineRunKey: string;
    label?: string;
    category?: HistoricalComparisonCategory;
  }) => void;
  onInspectSingleRun: (params: {
    appId: string;
    targetId: string;
    runKey: string;
  }) => void;
  onTogglePinBaseline?: (runKey: string) => void;
  onTriggerNewRun?: (appId: string) => void;
}

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function verdictTextStyles(verdict: OverallVerdict): {
  badge: string;
  label: string;
} {
  if (verdict === 'GO') {
    return {
      badge: 'text-emerald-700 dark:text-emerald-400 font-bold',
      label: 'GO · PASS',
    };
  }
  if (verdict === 'REVIEW') {
    return {
      badge: 'text-amber-700 dark:text-amber-400 font-bold',
      label: 'REVIEW',
    };
  }
  if (verdict === 'NO-GO') {
    return {
      badge: 'text-rose-700 dark:text-rose-400 font-bold',
      label: 'NO-GO · BLOCKED',
    };
  }
  return {
    badge: 'text-muted-foreground font-semibold',
    label: verdict,
  };
}

export const RunComparisonHistoryModal: React.FC<RunComparisonHistoryModalProps> = ({
  open,
  onClose,
  initialTab = 'comparisons',
  activeAppId,
  apps,
  runs,
  acceptedRules,
  comparisonOptions,
  savedPairs,
  activeCandidateRunKey,
  activeBaselineRunKey,
  onLoadComparison,
  onInspectSingleRun,
  onTogglePinBaseline,
  onTriggerNewRun,
}) => {
  const [activeTab, setActiveTab] = useState<'comparisons' | 'runs'>(initialTab);
  const [scopeAppId, setScopeAppId] = useState<string | 'ALL'>(activeAppId);
  const [categoryFilter, setCategoryFilter] = useState<
    HistoricalComparisonCategory | 'ALL'
  >('ALL');
  const [verdictFilter, setVerdictFilter] = useState<OverallVerdict | 'ALL'>('ALL');
  const [networkFilter, setNetworkFilter] = useState<'ALL' | 'staging' | 'prod'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  // Custom Pair Builder state
  const [builderCandKey, setBuilderCandKey] = useState<string>(activeCandidateRunKey);
  const [builderBaseKey, setBuilderBaseKey] = useState<string>(activeBaselineRunKey);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setScopeAppId(activeAppId);
      setBuilderCandKey(activeCandidateRunKey);
      setBuilderBaseKey(activeBaselineRunKey);
    }
  }, [open, initialTab, activeAppId, activeCandidateRunKey, activeBaselineRunKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const runCatalog = useMemo(() => buildRunHistoryCatalog(runs), [runs]);

  const comparisonCatalog = useMemo(
    () =>
      buildComparisonHistoryCatalog({
        runs,
        apps,
        rules: acceptedRules,
        options: comparisonOptions,
        savedPairs,
        activeCandidateRunKey,
        activeBaselineRunKey,
      }),
    [
      runs,
      apps,
      acceptedRules,
      comparisonOptions,
      savedPairs,
      activeCandidateRunKey,
      activeBaselineRunKey,
    ]
  );

  const filteredComparisons = useMemo(
    () =>
      filterComparisonHistory(comparisonCatalog, {
        appId: scopeAppId,
        category: categoryFilter,
        verdict: verdictFilter,
        query: searchQuery,
      }),
    [comparisonCatalog, scopeAppId, categoryFilter, verdictFilter, searchQuery]
  );

  const filteredRuns = useMemo(
    () =>
      filterRunHistory(runCatalog, {
        appId: scopeAppId,
        network: networkFilter,
        query: searchQuery,
      }),
    [runCatalog, scopeAppId, networkFilter, searchQuery]
  );

  const scopedRunsForBuilder = useMemo(
    () =>
      scopeAppId === 'ALL'
        ? runCatalog
        : runCatalog.filter((r) => r.run.appId === scopeAppId),
    [runCatalog, scopeAppId]
  );

  if (!open) return null;

  const activeProp = apps.find((a) => a.id === activeAppId);

  const handleLoadCustomBuilderPair = () => {
    const cand = runs.find((r) => r.key === builderCandKey);
    const base = runs.find((r) => r.key === builderBaseKey);
    if (!cand || !base) {
      toast.error('Select valid Side A and Side B runs to compare');
      return;
    }
    if (cand.key === base.key) {
      toast.info('Side A and Side B are the same run snapshot — pick two distinct runs or use Single Run mode');
      return;
    }
    onLoadComparison({
      appId: cand.appId,
      candidateTarget: cand.target,
      baselineTarget: base.target,
      candidateRunKey: cand.key,
      baselineRunKey: base.key,
      label: `${cand.target} (${cand.label || cand.key}) ↔ ${base.target} (${base.label || base.key})`,
      category: cand.target === base.target ? 'run-over-run' : 'custom-pair',
    });
    onClose();
  };

  const handleQuickRunOverRun = (network: 'staging' | 'prod') => {
    const targetApp = scopeAppId === 'ALL' ? activeAppId : scopeAppId;
    const activeRunKey =
      network === 'staging' ? activeCandidateRunKey : activeBaselineRunKey;
    const activeTargetMatch = runs.find((r) => r.key === activeRunKey)?.target;
    const latestWithPrev =
      runCatalog.find(
        (r) =>
          r.run.appId === targetApp &&
          r.run.target === activeTargetMatch &&
          r.predecessorRunKey
      ) ||
      runCatalog.find(
        (r) =>
          r.run.appId === targetApp &&
          r.run.network === network &&
          r.predecessorRunKey
      );
    if (latestWithPrev && latestWithPrev.predecessorRunKey) {
      const newer = latestWithPrev.run;
      const older = runs.find((r) => r.key === latestWithPrev.predecessorRunKey);
      if (older) {
        onLoadComparison({
          appId: newer.appId,
          candidateTarget: newer.target,
          baselineTarget: older.target,
          candidateRunKey: newer.key,
          baselineRunKey: older.key,
          label: `${newer.target}: ${newer.label || newer.key} vs ${older.label || older.key}`,
          category: 'run-over-run',
        });
        onClose();
        return;
      }
    }
    const matching = runCatalog.filter(
      (r) => r.run.appId === targetApp && r.run.network === network
    );
    if (matching.length < 2) {
      toast.info(`Need at least 2 ${network} runs on ${targetApp} for Run-over-Run comparison`);
      return;
    }
    const newer = matching[0].run;
    const older = matching[1].run;
    onLoadComparison({
      appId: newer.appId,
      candidateTarget: newer.target,
      baselineTarget: older.target,
      candidateRunKey: newer.key,
      baselineRunKey: older.key,
      label: `${newer.target}: ${newer.label || newer.key} vs ${older.label || older.key}`,
      category: 'run-over-run',
    });
    onClose();
  };

  const handleExportCsv = () => {
    const csv = exportComparisonHistoryCsv(filteredComparisons);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `release-gate-comparisons-${scopeAppId}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredComparisons.length} historical comparisons to CSV`);
  };

  return (
    <div
      data-testid="run-comparison-history-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Previous Runs and Comparisons Explorer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex flex-col w-full border border-[var(--sc-hairline)] bg-[var(--sc-surface)] text-foreground shadow-2xl transition-all overflow-hidden ${
          expanded
            ? 'h-[96vh] max-w-[97vw] rounded-2xl'
            : 'h-[88vh] max-h-[900px] max-w-6xl rounded-2xl'
        }`}
      >
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sc-hairline)] px-5 py-3.5 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary shrink-0" />
              <h2 className="font-display text-base font-bold tracking-tight text-foreground truncate">
                Previous Runs &amp; Comparisons History
              </h2>
              <span className="text-xs text-muted-foreground" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {filteredComparisons.length} comparisons · {filteredRuns.length} runs
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Inspect any historical release comparison, compare Latest vs Previous Run on the same environment, or pair any two run snapshots.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Site Scope Toggle */}
            <div
              className="inline-flex items-center rounded-lg bg-[var(--sc-surface-soft)] p-0.5 border border-[var(--sc-hairline)]"
              role="group"
              aria-label="Filter by site scope"
            >
              <button
                type="button"
                onClick={() => setScopeAppId(activeAppId)}
                data-testid="history-scope-active-site"
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  scopeAppId === activeAppId
                    ? 'bg-[var(--sc-surface)] text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {activeProp?.name || activeAppId} ({activeAppId})
              </button>
              <button
                type="button"
                onClick={() => setScopeAppId('ALL')}
                data-testid="history-scope-all-sites"
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  scopeAppId === 'ALL'
                    ? 'bg-[var(--sc-surface)] text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All Sites ({apps.length})
              </button>
            </div>

            {onTriggerNewRun && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTriggerNewRun(scopeAppId === 'ALL' ? activeAppId : scopeAppId);
                }}
                data-testid="history-trigger-new-run"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 cursor-pointer transition-opacity whitespace-nowrap"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Run New Check</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              data-testid="history-export-csv"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2.5 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              data-testid="history-expand-toggle"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer transition-colors whitespace-nowrap"
            >
              {expanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Compact</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Full Screen</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              data-testid="history-close-btn"
              aria-label="Close history modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Single Unified Scrollable Body Viewport */}
        <div
          data-testid="history-scroll-viewport"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-4"
        >
          {/* Custom Pair & Quick Run-over-Run Comparison Bar */}
          <div
            data-testid="custom-pair-builder-bar"
            className="rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/70 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-display font-bold text-foreground">
                  Compare Any Two Historical Runs
                </span>
                <span className="text-muted-foreground" aria-hidden="true">
                  ·
                </span>
                <span className="text-muted-foreground">
                  Pick Side A and Side B below or use 1-click Run-over-Run presets
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickRunOverRun('staging')}
                  data-testid="btn-preset-staging-ror"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--sc-hairline)] bg-[var(--sc-surface)] px-2.5 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>Staging: Latest vs Previous Run</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickRunOverRun('prod')}
                  data-testid="btn-preset-prod-ror"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--sc-hairline)] bg-[var(--sc-surface)] px-2.5 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>Prod: Latest vs Previous Run</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-[1fr_auto_1fr_auto] items-center">
              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Side A (Candidate Run Snapshot)
                </label>
                <select
                  value={builderCandKey}
                  onChange={(e) => setBuilderCandKey(e.target.value)}
                  data-testid="history-builder-select-cand"
                  aria-label="Side A Candidate Run Snapshot"
                  className="studio-input h-8.5 w-full rounded-lg px-2.5 font-mono text-xs text-foreground tabular-nums"
                >
                  {scopedRunsForBuilder.map((item) => (
                    <option key={`builder-a-${item.run.key}`} value={item.run.key}>
                      #{item.sequenceNumber} · {item.run.target} · {item.run.label || item.run.key} ({item.run.passedTests}/{item.run.totalTests} pass · PoP {item.popCode} · {formatTimestamp(item.run.startTime)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end justify-center pt-4">
                <button
                  type="button"
                  onClick={() => {
                    const tmp = builderCandKey;
                    setBuilderCandKey(builderBaseKey);
                    setBuilderBaseKey(tmp);
                  }}
                  data-testid="history-builder-swap"
                  title="Swap Side A and Side B runs"
                  aria-label="Swap Side A and Side B runs"
                  className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface)] text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Side B (Baseline Run Snapshot)
                </label>
                <select
                  value={builderBaseKey}
                  onChange={(e) => setBuilderBaseKey(e.target.value)}
                  data-testid="history-builder-select-base"
                  aria-label="Side B Baseline Run Snapshot"
                  className="studio-input h-8.5 w-full rounded-lg px-2.5 font-mono text-xs text-foreground tabular-nums"
                >
                  {scopedRunsForBuilder.map((item) => (
                    <option key={`builder-b-${item.run.key}`} value={item.run.key}>
                      #{item.sequenceNumber} · {item.run.target} · {item.run.label || item.run.key} ({item.run.passedTests}/{item.run.totalTests} pass · PoP {item.popCode} · {formatTimestamp(item.run.startTime)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pt-4">
                <button
                  type="button"
                  onClick={handleLoadCustomBuilderPair}
                  data-testid="btn-load-custom-pair"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 cursor-pointer transition-opacity whitespace-nowrap"
                >
                  <GitCompareArrows className="h-3.5 w-3.5" />
                  <span>Compare Selected Runs</span>
                </button>
              </div>
            </div>
          </div>

          {/* Primary Sub-Tabs & Search / Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sc-hairline)] pb-3">
            <div
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--sc-surface-soft)] p-1 border border-[var(--sc-hairline)]"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'comparisons'}
                onClick={() => setActiveTab('comparisons')}
                data-testid="history-tab-comparisons"
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'comparisons'
                    ? 'bg-[var(--sc-surface)] text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                1. Previous Comparisons ({filteredComparisons.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'runs'}
                onClick={() => setActiveTab('runs')}
                data-testid="history-tab-runs"
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'runs'
                    ? 'bg-[var(--sc-surface)] text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                2. Previous Individual Runs ({filteredRuns.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeTab === 'comparisons' ? (
                <>
                  <div
                    className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--sc-surface-soft)] p-0.5 border border-[var(--sc-hairline)]"
                    role="group"
                    aria-label="Filter comparisons by category"
                  >
                    {(
                      [
                        { id: 'ALL', label: 'All Types' },
                        { id: 'cross-env', label: 'Cross-Env' },
                        { id: 'run-over-run', label: 'Run-over-Run' },
                        { id: 'pinned-baseline', label: 'Pinned Baseline' },
                        { id: 'custom-pair', label: 'Custom' },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        data-testid={`history-filter-cat-${cat.id}`}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          categoryFilter === cat.id
                            ? 'bg-[var(--sc-surface)] text-foreground shadow-xs font-semibold'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={verdictFilter}
                    onChange={(e) =>
                      setVerdictFilter(e.target.value as OverallVerdict | 'ALL')
                    }
                    aria-label="Filter comparisons by verdict"
                    data-testid="history-filter-verdict"
                    className="studio-input h-8 rounded-lg px-2.5 text-xs text-foreground"
                  >
                    <option value="ALL">All Verdicts</option>
                    <option value="GO">GO (Release Ready)</option>
                    <option value="REVIEW">REVIEW (Minor Drift)</option>
                    <option value="NO-GO">NO-GO (Blocker Diff)</option>
                  </select>
                </>
              ) : (
                <div
                  className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--sc-surface-soft)] p-0.5 border border-[var(--sc-hairline)]"
                  role="group"
                  aria-label="Filter runs by network"
                >
                  {(
                    [
                      { id: 'ALL', label: 'All Environments' },
                      { id: 'staging', label: 'Staging Runs' },
                      { id: 'prod', label: 'Production Runs' },
                    ] as const
                  ).map((net) => (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setNetworkFilter(net.id)}
                      data-testid={`history-filter-net-${net.id}`}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        networkFilter === net.id
                          ? 'bg-[var(--sc-surface)] text-foreground shadow-xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {net.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search target, run label, PoP..."
                  aria-label="Search previous runs and comparisons"
                  data-testid="history-search-input"
                  className="studio-input h-8 w-56 rounded-lg pl-8 pr-3 text-xs text-foreground"
                />
              </div>
            </div>
          </div>

          {/* TAB 1: PREVIOUS COMPARISONS TABLE */}
          {activeTab === 'comparisons' && (
            <div className="rounded-xl border border-[var(--sc-hairline)] overflow-hidden">
              <div className="overflow-x-auto">
                <table
                  data-testid="previous-comparisons-table"
                  className="w-full text-left border-collapse text-xs"
                >
                  <thead>
                    <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-[11px] font-semibold text-muted-foreground">
                      <th className="py-2.5 px-3.5">Verdict</th>
                      <th className="py-2.5 px-3.5">Comparison &amp; Type</th>
                      <th className="py-2.5 px-3.5">Side A (Candidate) ↔ Side B (Baseline)</th>
                      <th className="py-2.5 px-3.5 text-right">3-Dim Diff Breakdown</th>
                      <th className="py-2.5 px-3.5 text-right">PoP &amp; P95 Latency</th>
                      <th className="py-2.5 px-3.5 text-right">Compared At</th>
                      <th className="py-2.5 px-3.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sc-hairline)]">
                    {filteredComparisons.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-8 text-center text-xs text-muted-foreground"
                        >
                          No previous comparisons match the current filter. Clear filters or click &ldquo;Run New Check&rdquo; above.
                        </td>
                      </tr>
                    ) : (
                      filteredComparisons.map((entry: ComparisonHistoryEntry) => {
                        const vStyle = verdictTextStyles(entry.headlineVerdict);
                        return (
                          <tr
                            key={entry.id}
                            data-testid={`comparison-history-row-${entry.id}`}
                            className={`transition-colors hover:bg-[var(--sc-surface-soft)]/70 ${
                              entry.isActiveInWorkbench
                                ? 'bg-primary/[0.04]'
                                : ''
                            }`}
                          >
                            <td className="py-3 px-3.5 align-top whitespace-nowrap">
                              <div className={`font-mono text-xs tabular-nums ${vStyle.badge}`}>
                                {vStyle.label}
                              </div>
                              {entry.isActiveInWorkbench && (
                                <div className="mt-0.5 font-mono text-[10px] font-semibold text-primary">
                                  ✓ Active in Workbench
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3.5 align-top">
                              <div className="font-semibold text-foreground">
                                {entry.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span>{entry.categoryLabel}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{entry.appId}</span>
                                {entry.isPinnedBaseline && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-primary font-medium">
                                      Pinned Baseline
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top font-mono text-[11px]">
                              <div className="text-foreground">
                                <span className="font-semibold text-primary">A:</span>{' '}
                                {entry.candidateTarget} ({entry.candidateRun.label || entry.candidateRunKey})
                              </div>
                              <div className="mt-0.5 text-muted-foreground">
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  B:
                                </span>{' '}
                                {entry.baselineTarget} ({entry.baselineRun.label || entry.baselineRunKey})
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-foreground font-semibold">
                                {entry.totalDiffCount === 0
                                  ? `0 diffs (${entry.totalChecks}/${entry.totalChecks} match)`
                                  : `${entry.totalDiffCount} diffs across ${entry.totalChecks} checks`}
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">
                                Hdr {entry.headerDiffCount} · Ck {entry.cookieDiffCount} · Vis{' '}
                                {entry.visualDiffCount}
                                {entry.topDiffTestIds.length > 0
                                  ? ` (${entry.topDiffTestIds.join(', ')})`
                                  : ''}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-foreground">
                                PoP {entry.popCode} · {entry.p95CandidateMs}ms vs{' '}
                                {entry.p95BaselineMs}ms
                              </div>
                              <div
                                className={`mt-0.5 text-[11px] ${
                                  entry.latencyDeltaMs > 25
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {entry.latencyDeltaMs >= 0
                                  ? `+${entry.latencyDeltaMs}ms delta`
                                  : `${entry.latencyDeltaMs}ms delta`}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                              {formatTimestamp(entry.comparedAt)}
                            </td>

                            <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  onLoadComparison({
                                    appId: entry.appId,
                                    candidateTarget: entry.candidateTarget,
                                    baselineTarget: entry.baselineTarget,
                                    candidateRunKey: entry.candidateRunKey,
                                    baselineRunKey: entry.baselineRunKey,
                                    label: entry.title,
                                    category: entry.category,
                                  });
                                  onClose();
                                }}
                                data-testid={`btn-inspect-comparison-${entry.id}`}
                                className={`inline-flex h-7.5 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold cursor-pointer transition-colors ${
                                  entry.isActiveInWorkbench
                                    ? 'border border-primary/40 bg-primary/10 text-primary'
                                    : 'bg-primary text-primary-foreground hover:opacity-90'
                                }`}
                              >
                                <span>
                                  {entry.isActiveInWorkbench
                                    ? 'Viewing Now'
                                    : 'Load Comparison'}
                                </span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: PREVIOUS INDIVIDUAL RUNS TABLE */}
          {activeTab === 'runs' && (
            <div className="rounded-xl border border-[var(--sc-hairline)] overflow-hidden">
              <div className="overflow-x-auto">
                <table
                  data-testid="previous-runs-table"
                  className="w-full text-left border-collapse text-xs"
                >
                  <thead>
                    <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-[11px] font-semibold text-muted-foreground">
                      <th className="py-2.5 px-3.5">Run # &amp; Snapshot Label</th>
                      <th className="py-2.5 px-3.5">Target &amp; Edge PoP</th>
                      <th className="py-2.5 px-3.5 text-right">Pass Rate</th>
                      <th className="py-2.5 px-3.5 text-right">Avg / P95 Latency</th>
                      <th className="py-2.5 px-3.5">Check HTTP Statuses</th>
                      <th className="py-2.5 px-3.5 text-right">Executed At</th>
                      <th className="py-2.5 px-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sc-hairline)]">
                    {filteredRuns.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-8 text-center text-xs text-muted-foreground"
                        >
                          No previous runs match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredRuns.map((item) => {
                        const { run } = item;
                        const isCurrentA = run.key === activeCandidateRunKey;
                        const isCurrentB = run.key === activeBaselineRunKey;
                        return (
                          <tr
                            key={run.key}
                            data-testid={`run-history-row-${run.key}`}
                            className={`transition-colors hover:bg-[var(--sc-surface-soft)]/70 ${
                              isCurrentA || isCurrentB ? 'bg-primary/[0.04]' : ''
                            }`}
                          >
                            <td className="py-3 px-3.5 align-top">
                              <div className="flex items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums">
                                <span>#{item.sequenceNumber}</span>
                                <span>·</span>
                                <span>{run.label || run.key}</span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground font-mono">
                                <span>{run.key}</span>
                                {item.isLatestForTarget && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                      Latest
                                    </span>
                                  </>
                                )}
                                {run.pinnedAsBaseline && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-primary font-semibold">
                                      Pinned Baseline
                                    </span>
                                  </>
                                )}
                                {isCurrentA && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-primary font-semibold">
                                      Active Side A
                                    </span>
                                  </>
                                )}
                                {isCurrentB && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                      Active Side B
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top font-mono text-[11px]">
                              <div className="text-foreground font-semibold">
                                {run.target}
                              </div>
                              <div className="mt-0.5 text-muted-foreground">
                                PoP {item.popCode} · {item.edgeIp}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div
                                className={
                                  item.passRatePct === 100
                                    ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                    : 'text-amber-700 dark:text-amber-400 font-bold'
                                }
                              >
                                {run.passedTests}/{run.totalTests} PASS ({item.passRatePct}%)
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">
                                {item.httpErrorCount === 0
                                  ? '0 HTTP 4xx/5xx'
                                  : `${item.httpErrorCount} HTTP errors`}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-foreground font-semibold">
                                P95 {item.p95DurationMs}ms
                              </div>
                              <div className="mt-0.5 text-[11px] text-muted-foreground">
                                Avg {item.avgDurationMs}ms
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top font-mono text-[11px] text-muted-foreground">
                              <div className="max-w-xs truncate">
                                {run.results
                                  .slice(0, 6)
                                  .map((r) => `${r.id}:${r.actualStatus}`)
                                  .join(' · ')}
                                {run.results.length > 6
                                  ? ` +${run.results.length - 6} more`
                                  : ''}
                              </div>
                              <div className="mt-0.5 text-[10px] text-muted-foreground">
                                Operator: {run.by}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-right font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                              {formatTimestamp(run.startTime)}
                            </td>

                            <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onInspectSingleRun({
                                      appId: run.appId,
                                      targetId: run.target,
                                      runKey: run.key,
                                    });
                                    onClose();
                                  }}
                                  data-testid={`btn-inspect-single-run-${run.key}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer transition-opacity"
                                >
                                  <span>Inspect Run</span>
                                </button>

                                {item.predecessorRunKey && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onLoadComparison({
                                        appId: run.appId,
                                        candidateTarget: run.target,
                                        baselineTarget: run.target,
                                        candidateRunKey: run.key,
                                        baselineRunKey: item.predecessorRunKey!,
                                        label: `${run.target}: ${run.label || run.key} vs Previous Run`,
                                        category: 'run-over-run',
                                      });
                                      onClose();
                                    }}
                                    data-testid={`btn-compare-vs-prev-${run.key}`}
                                    title="Compare this run against its immediately preceding run on the same environment"
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2 text-[11px] font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors"
                                  >
                                    <span>vs Prev Run</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setBuilderCandKey(run.key);
                                    toast.success(`Selected ${run.label || run.key} as Side A`);
                                  }}
                                  data-testid={`btn-set-side-a-${run.key}`}
                                  className={`inline-flex h-7 items-center rounded-md border px-2 font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
                                    builderCandKey === run.key
                                      ? 'border-primary bg-primary/12 text-primary'
                                      : 'border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  {builderCandKey === run.key ? '✓ Side A' : 'Side A'}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setBuilderBaseKey(run.key);
                                    toast.success(`Selected ${run.label || run.key} as Side B`);
                                  }}
                                  data-testid={`btn-set-side-b-${run.key}`}
                                  className={`inline-flex h-7 items-center rounded-md border px-2 font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
                                    builderBaseKey === run.key
                                      ? 'border-emerald-600/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                      : 'border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  {builderBaseKey === run.key ? '✓ Side B' : 'Side B'}
                                </button>

                                {onTogglePinBaseline && (
                                  <button
                                    type="button"
                                    onClick={() => onTogglePinBaseline(run.key)}
                                    data-testid={`btn-pin-baseline-${run.key}`}
                                    title={
                                      run.pinnedAsBaseline
                                        ? 'Unpin baseline run'
                                        : 'Pin this run as golden baseline'
                                    }
                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md border cursor-pointer transition-colors ${
                                      run.pinnedAsBaseline
                                        ? 'border-primary/40 bg-primary/12 text-primary'
                                        : 'border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    {run.pinnedAsBaseline ? (
                                      <Check className="h-3.5 w-3.5" />
                                    ) : (
                                      <Bookmark className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
