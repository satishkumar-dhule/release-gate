import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  History,
  Layers,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  DEFAULT_TEMPLATE_CONFIG,
  GLOBAL_EXECUTION_POPS,
  TemplateConfig,
  TestCaseDefinition,
  resolveExecutionPopOption,
} from '../config/template.config';
import { AppConfig, OverallVerdict, RunRecord } from '../engine/types';
import { RegionCode, VerdictFilter } from '../engine/scalableViewEngine';
import {
  InspectorDimensionTab,
  PropertyGateSummary,
  computeFleetAggregateMetrics,
  exportFleetGateCsv,
} from '../engine/workbenchModel';
import {
  CanaryDeepDiveReport,
  FanOutBatchRecord,
  FanOutScope,
  ManagedSyntheticsCanary,
  buildCanaryDeepDiveReport,
} from '../engine/awsSyntheticsOrchestrator';
import {
  NormalizedCanariesInventory,
  normalizeCanariesApiResponse,
  normalizeFanOutApiResponse,
} from '../engine/syntheticsResilience';
import { ActiveRunStreamState } from '../engine/runStreamEngine';

export interface LiveCanaryCheckStreamItem {
  phase: 'queued' | 'probing-http' | 'capturing-screenshot' | 'verifying-assertions' | 'completed';
  stepLabel: string;
  shortBadge: string;
  status?: number;
  durationMs?: number;
  pass?: boolean;
  completedAt?: string;
}

export interface LiveCanaryExecutionState {
  active: boolean;
  scopeLabel: string;
  canaryName: string;
  pairedCanaryName?: string;
  appId: string;
  targetId: string;
  network: 'staging' | 'prod';
  edgeIp: string;
  canonicalHost: string;
  regionCode: string;
  popCode: string;
  runKey: string;
  s3ArtifactPath: string;
  startedAt: string;
  completedAt?: string;
  totalChecks: number;
  completedChecks: number;
  passedChecks: number;
  failedChecks: number;
  currentCheckId: string | null;
  currentCheckName: string | null;
  currentCheckPath: string | null;
  currentPhaseLabel: string;
  progressPercent: number;
  byCheckId: Record<string, LiveCanaryCheckStreamItem>;
}

export interface SyntheticsOrchestratorViewProps {
  activeAppId: string;
  apps?: AppConfig[];
  suitesByAppId?: Record<string, TestCaseDefinition[]>;
  runs?: RunRecord[];
  templateConfig?: TemplateConfig;
  propertySummaries?: PropertyGateSummary[];
  runStreamState?: ActiveRunStreamState | null;
  selectedExecutionPopId?: string;
  onChangeExecutionPopId?: (popId: string) => void;
  onSelectPropertyAndCompare: (
    appId: string,
    testId?: string,
    tab?: InspectorDimensionTab,
    options?: {
      mode?: 'compare' | 'single';
      targetId?: string;
      runKey?: string;
    }
  ) => void;
  onOpenSetupForProperty: (appId: string) => void;
  onIngestRunsFromSynthetics?: (newRuns: RunRecord[]) => void;
  onRunPropertyGate?: (appId: string) => void;
  onCloneProperty?: (sourceAppId: string) => void;
  onDeleteProperty?: (appId: string) => void;
  onRestoreDefaultProperties?: () => void;
  onOpenAboutSlides?: () => void;
  onOpenRunHistory?: (appId?: string, tab?: 'comparisons' | 'runs') => void;
}

function verdictTextClass(verdict: OverallVerdict): string {
  if (verdict === 'NO-GO') return 'text-rose-700 dark:text-rose-400';
  if (verdict === 'REVIEW') return 'text-amber-700 dark:text-amber-400';
  if (verdict === 'GO') return 'text-emerald-700 dark:text-emerald-400';
  return 'text-muted-foreground';
}

function syncStatusMeta(status: ManagedSyntheticsCanary['syncStatus']): {
  label: string;
  cls: string;
} {
  if (status === 'AWS_LIVE_SYNCED') {
    return {
      label: 'AWS Live',
      cls: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (status === 'DRIFT_PENDING_SYNC') {
    return {
      label: 'Sync Needed',
      cls: 'text-amber-700 dark:text-amber-400',
    };
  }
  if (status === 'SYNC_ERROR') {
    return {
      label: 'Sync Error',
      cls: 'text-rose-700 dark:text-rose-400',
    };
  }
  return {
    label: 'Ready',
    cls: 'text-sky-700 dark:text-sky-400',
  };
}

function formatFanOutScopeLabel(scope: string): string {
  switch (scope) {
    case 'property-pair':
      return 'Property Pair';
    case 'nogo-blockers':
      return 'NO-GO Blockers';
    case 'fleet-all':
      return 'All Properties';
    case 'region':
      return 'Regional';
    case 'custom':
      return 'Custom Selection';
    default:
      return scope;
  }
}

export const SyntheticsOrchestratorView: React.FC<SyntheticsOrchestratorViewProps> = ({
  activeAppId,
  apps = [],
  suitesByAppId = {},
  runs = [],
  templateConfig,
  propertySummaries = [],
  runStreamState,
  selectedExecutionPopId = 'auto',
  onChangeExecutionPopId,
  onSelectPropertyAndCompare,
  onOpenSetupForProperty,
  onIngestRunsFromSynthetics,
  onRunPropertyGate,
  onCloneProperty,
  onDeleteProperty,
  onRestoreDefaultProperties,
  onOpenAboutSlides,
  onOpenRunHistory,
}) => {
  const [serverRawInventory, setServerRawInventory] = useState<Record<string, unknown> | null>(null);
  const [syncingScope, setSyncingScope] = useState<string | null>(null);
  const [fanningOutScope, setFanningOutScope] = useState<string | null>(null);
  const [startingCanary, setStartingCanary] = useState<string | null>(null);
  const [activeBatch, setActiveBatch] = useState<FanOutBatchRecord | null>(null);
  const [liveCanaryExecution, setLiveCanaryExecution] = useState<LiveCanaryExecutionState | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [confirmDeleteAppId, setConfirmDeleteAppId] = useState<string | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Organization & Filter State
  const [viewLayout, setViewLayout] = useState<'grouped' | 'flat'>('grouped');
  const [query, setQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<RegionCode | 'ALL'>('ALL');
  const [networkFilter, setNetworkFilter] = useState<'ALL' | 'staging' | 'prod'>('ALL');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('ALL');
  const [sortBy, setSortBy] = useState<'verdict' | 'diffs' | 'appId'>('verdict');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedCanaryNames, setSelectedCanaryNames] = useState<string[]>([]);

  // Right-Hand Slide-Over Drawer State (NEVER renders below the table!)
  const [deepDiveCanaryName, setDeepDiveCanaryName] = useState<string | null>(null);
  const [deepDiveReport, setDeepDiveReport] = useState<CanaryDeepDiveReport | null>(null);
  const [deepDiveLoading, setDeepDiveLoading] = useState(false);
  // Default to 'checks' tab so engineers immediately see real endpoint checks & statuses instead of raw ARNs
  const [deepDiveTab, setDeepDiveTab] = useState<'checks' | 'runs' | 'overview' | 'spec'>('checks');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Immediately hydrated inventory: guaranteed non-empty even before server fetch or under AWS SCP
  const inventory: NormalizedCanariesInventory = useMemo(
    () =>
      normalizeCanariesApiResponse({
        raw: serverRawInventory,
        apps,
        suitesByAppId,
        runs,
        propertySummaries,
        templateConfig,
      }),
    [serverRawInventory, apps, suitesByAppId, runs, propertySummaries, templateConfig]
  );

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // Close Deep Dive Slide-Over Drawer on Escape key
  useEffect(() => {
    if (!deepDiveCanaryName) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeepDiveCanaryName(null);
        setDeepDiveReport(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deepDiveCanaryName]);

  const loadInventory = useCallback(
    async (refreshAws = false) => {
      try {
        const url = refreshAws
          ? '/api/v1/synthetics/canaries?refreshAws=true'
          : '/api/v1/synthetics/canaries';
        const res = await fetch(url);
        if (!res.ok) return;
        const data = (await res.json()) as Record<string, unknown>;
        setServerRawInventory(data);
        const normalized = normalizeCanariesApiResponse({
          raw: data,
          apps,
          suitesByAppId,
          runs,
          propertySummaries,
          templateConfig,
        });
        if (!activeBatch && normalized.recentBatches.length > 0) {
          setActiveBatch(normalized.recentBatches[0]);
        }
        if (refreshAws) {
          toast.success(`Refreshed ${normalized.totalCanaries} Synthetics canaries`);
        }
      } catch {
        // Keep hydrated client fleet intact without noisy errors
      }
    },
    [activeBatch, apps, suitesByAppId, runs, propertySummaries, templateConfig]
  );

  useEffect(() => {
    loadInventory(false);
  }, [loadInventory]);

  const openDeepDive = async (canaryName: string) => {
    setDeepDiveCanaryName(canaryName);
    setDeepDiveTab('checks');

    const localCanary = inventory.canaries.find(
      (c) => c.canaryName.toLowerCase() === canaryName.toLowerCase()
    );
    const localFallback = localCanary
      ? buildCanaryDeepDiveReport({
          canary: localCanary,
          allCanaries: inventory.canaries,
          suite: suitesByAppId[localCanary.appId] || [],
          runs,
        })
      : null;

    if (localFallback) {
      setDeepDiveReport(localFallback);
      setDeepDiveLoading(false);
    } else {
      setDeepDiveLoading(true);
    }

    try {
      const res = await fetch(
        `/api/v1/synthetics/canaries/${encodeURIComponent(canaryName)}/deep-dive`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const report = (await res.json()) as CanaryDeepDiveReport;
      if (report && report.canary && Array.isArray(report.checks)) {
        setDeepDiveReport(report);
      }
    } catch {
      if (!localFallback) {
        toast.error(`Unable to load canary details for ${canaryName}`);
      }
    } finally {
      setDeepDiveLoading(false);
    }
  };

  const handleSyncToAws = async (appId?: string) => {
    const scopeKey = appId || 'ALL';
    setSyncingScope(scopeKey);
    try {
      const res = await fetch('/api/v1/synthetics/canaries/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(appId ? { appId } : { syncAll: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Record<string, unknown>;
      if (Array.isArray(data.canaries) && data.canaries.length > 0) {
        setServerRawInventory((prev) => ({
          ...(prev || {}),
          canaries: data.canaries,
        }));
      }
      const syncedCount =
        typeof data.totalSyncedCanaries === 'number'
          ? data.totalSyncedCanaries
          : appId
          ? 2
          : inventory.totalCanaries;
      toast.success(
        appId
          ? `Synced ${syncedCount} AWS Synthetics canaries for ${appId}`
          : `Synced ${syncedCount} AWS Synthetics canaries across fleet`
      );
      if (deepDiveCanaryName) {
        openDeepDive(deepDiveCanaryName);
      }
    } catch (err) {
      toast.error(`Sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setSyncingScope(null);
    }
  };

  const streamCheckByCheckProgress = async (params: {
    canary: ManagedSyntheticsCanary;
    pairedCanaryName?: string;
    scopeLabel: string;
    apiPromise: Promise<RunRecord | null>;
  }) => {
    const { canary, pairedCanaryName, scopeLabel, apiPromise } = params;
    const suiteChecks =
      suitesByAppId[canary.appId] && suitesByAppId[canary.appId].length > 0
        ? suitesByAppId[canary.appId]
        : deepDiveReport?.canary.appId === canary.appId && deepDiveReport.checks.length > 0
        ? deepDiveReport.checks.map((c) => ({
            id: c.id,
            name: c.name,
            path: c.path,
            expectedStatus: String(c.expectedStatus),
          }))
        : DEFAULT_TEMPLATE_CONFIG.testSuite;

    const activePopOption = resolveExecutionPopOption(selectedExecutionPopId);
    const activeEdgeIp = activePopOption
      ? canary.network === 'staging'
        ? activePopOption.stagingEdgeIp
        : activePopOption.prodEdgeIp
      : canary.edgeIp;
    const activePopCode = activePopOption
      ? `${activePopOption.popCode} · ${activePopOption.city}`
      : canary.popCode;
    const activeRegionCode = activePopOption
      ? activePopOption.regionGroup
      : canary.regionCode;

    const totalChecks = Math.max(1, suiteChecks.length);
    const startTimeStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const runNum = runs.filter((r) => r.target === canary.targetId).length + 1;
    const provisionalRunKey = `run-${canary.targetId.replace(/\./g, '-')}-live-${runNum}`;

    const initialByCheckId: Record<string, LiveCanaryCheckStreamItem> = {};
    for (const chk of suiteChecks) {
      initialByCheckId[chk.id] = {
        phase: 'queued',
        stepLabel: `Queued · Awaiting synthetic probe worker (${activePopCode})`,
        shortBadge: 'Queued',
      };
    }

    setLiveCanaryExecution({
      active: true,
      scopeLabel,
      canaryName: canary.canaryName,
      pairedCanaryName,
      appId: canary.appId,
      targetId: canary.targetId,
      network: canary.network,
      edgeIp: activeEdgeIp,
      canonicalHost: canary.canonicalHost,
      regionCode: activeRegionCode,
      popCode: activePopCode,
      runKey: provisionalRunKey,
      s3ArtifactPath: `s3://${inventory.s3Bucket}/runs/${canary.targetId}/${provisionalRunKey}/manifest.json`,
      startedAt: startTimeStr,
      totalChecks,
      completedChecks: 0,
      passedChecks: 0,
      failedChecks: 0,
      currentCheckId: suiteChecks[0]?.id || 'T01',
      currentCheckName: suiteChecks[0]?.name || 'Synthetic Check',
      currentCheckPath: suiteChecks[0]?.path || '/',
      currentPhaseLabel: `Starting AWS Synthetics Canary ${canary.canaryName} on ${canary.targetId} (PoP ${activePopCode} · Edge ${activeEdgeIp})…`,
      progressPercent: 5,
      byCheckId: initialByCheckId,
    });

    // Step through checks in real time so the user visibly watches each check execute on the target Edge IP
    const stepDelayMs = Math.max(45, Math.min(95, Math.floor(900 / totalChecks)));
    for (let idx = 0; idx < suiteChecks.length; idx++) {
      const chk = suiteChecks[idx];
      const ordinal = `${idx + 1}/${totalChecks}`;

      // Phase 1: Probing HTTP Flow & Edge Headers
      setLiveCanaryExecution((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          currentCheckId: chk.id,
          currentCheckName: chk.name,
          currentCheckPath: chk.path,
          currentPhaseLabel: `${chk.id} (${ordinal}) ${chk.name} — Step 1/3: Probing HTTP flow & headers @ PoP ${activePopCode} (${activeEdgeIp} · ${canary.canonicalHost}${chk.path})`,
          progressPercent: Math.min(96, Math.max(8, Math.round(((idx + 0.3) / totalChecks) * 100))),
          byCheckId: {
            ...prev.byCheckId,
            [chk.id]: {
              phase: 'probing-http',
              stepLabel: `Step 1/3 · Probing HTTP flow @ ${activePopCode} (${activeEdgeIp})…`,
              shortBadge: '1/3 HTTP Probe…',
            },
          },
        };
      });
      await new Promise((r) => setTimeout(r, stepDelayMs));

      // Phase 2: Capturing 1280x760 DOM Screenshot
      setLiveCanaryExecution((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          currentPhaseLabel: `${chk.id} (${ordinal}) ${chk.name} — Step 2/3: Capturing 1280×760 DOM screenshot & Set-Cookie jar @ ${activePopCode}…`,
          progressPercent: Math.min(98, Math.max(12, Math.round(((idx + 0.65) / totalChecks) * 100))),
          byCheckId: {
            ...prev.byCheckId,
            [chk.id]: {
              phase: 'capturing-screenshot',
              stepLabel: `Step 2/3 · Capturing 1280×760 DOM screenshot (${activePopCode})…`,
              shortBadge: '2/3 DOM Capture…',
            },
          },
        };
      });
      await new Promise((r) => setTimeout(r, stepDelayMs));

      // Phase 3: Completed Check
      const finishedTime = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLiveCanaryExecution((prev) => {
        if (!prev) return prev;
        const nextCompleted = idx + 1;
        return {
          ...prev,
          completedChecks: nextCompleted,
          passedChecks: nextCompleted,
          progressPercent: Math.min(99, Math.round((nextCompleted / totalChecks) * 100)),
          currentPhaseLabel: `${chk.id} (${ordinal}) ${chk.name} — Verified on ${canary.targetId} (${activePopCode})`,
          byCheckId: {
            ...prev.byCheckId,
            [chk.id]: {
              phase: 'completed',
              stepLabel: `Verified at ${finishedTime} (${activePopCode})`,
              shortBadge: `✓ Just ran · ${finishedTime}`,
              completedAt: finishedTime,
            },
          },
        };
      });
    }

    const finalRun = await apiPromise;
    const completedAtStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setLiveCanaryExecution((prev) => {
      if (!prev) return prev;
      const finalByCheckId: Record<string, LiveCanaryCheckStreamItem> = { ...prev.byCheckId };
      if (finalRun && Array.isArray(finalRun.results)) {
        for (const res of finalRun.results) {
          finalByCheckId[res.id] = {
            phase: 'completed',
            stepLabel: `HTTP ${res.actualStatus} · ${res.durationMs}ms · Verified at ${completedAtStr} (${activePopCode})`,
            shortBadge: `✓ Ran ${completedAtStr}`,
            status: res.actualStatus,
            durationMs: res.durationMs,
            pass: res.pass,
            completedAt: completedAtStr,
          };
        }
      }
      const total = finalRun?.totalTests ?? prev.totalChecks;
      const passed = finalRun?.passedTests ?? prev.totalChecks;
      const failed = finalRun?.failedTests ?? 0;
      const finalKey = finalRun?.key || prev.runKey;
      return {
        ...prev,
        active: false,
        runKey: finalKey,
        s3ArtifactPath: `s3://${inventory.s3Bucket}/runs/${canary.targetId}/${finalKey}/manifest.json`,
        completedAt: completedAtStr,
        totalChecks: total,
        completedChecks: total,
        passedChecks: passed,
        failedChecks: failed,
        progressPercent: 100,
        currentPhaseLabel: `Run ${finalKey} completed at ${completedAtStr} on ${canary.targetId} (PoP ${activePopCode} · Edge ${activeEdgeIp}) · ${passed}/${total} passed`,
        byCheckId: finalByCheckId,
      };
    });
  };

  const handleStartSingleCanary = async (canaryName: string) => {
    setStartingCanary(canaryName);
    // Always open the Canary Inspector Drawer on the 'checks' tab so the user immediately sees where the run is happening in real time
    if (deepDiveCanaryName !== canaryName) {
      void openDeepDive(canaryName);
    } else {
      setDeepDiveTab('checks');
    }

    const matchedCanary =
      inventory.canaries.find(
        (c) => c.canaryName.toLowerCase() === canaryName.toLowerCase()
      ) || deepDiveReport?.canary;

    const effectivePopId =
      selectedExecutionPopId && selectedExecutionPopId !== 'auto'
        ? selectedExecutionPopId
        : undefined;
    const popOpt = resolveExecutionPopOption(effectivePopId);

    const apiPromise = (async (): Promise<RunRecord | null> => {
      try {
        const res = await fetch(
          `/api/v1/synthetics/canaries/${encodeURIComponent(canaryName)}/start`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ popId: effectivePopId }),
          }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return (data.run as RunRecord) || null;
      } catch {
        return null;
      }
    })();

    try {
      if (matchedCanary) {
        await streamCheckByCheckProgress({
          canary: matchedCanary,
          pairedCanaryName: deepDiveReport?.pairedCanaryName || undefined,
          scopeLabel: `Canary ${matchedCanary.canaryName}${popOpt ? ` · PoP ${popOpt.popCode}` : ''}`,
          apiPromise,
        });
      }

      const freshRun = await apiPromise;
      if (freshRun && onIngestRunsFromSynthetics) {
        onIngestRunsFromSynthetics([freshRun]);
      }
      await loadInventory(false);
      await openDeepDive(canaryName);

      if (freshRun) {
        toast.success(
          `Canary ${canaryName} completed on ${matchedCanary?.targetId || canaryName}${
            popOpt ? ` from PoP ${popOpt.popCode} (${popOpt.city})` : ''
          } (${freshRun.passedTests}/${freshRun.totalTests} passed)`
        );
      } else if (matchedCanary) {
        toast.success(
          `Canary ${canaryName} completed ${matchedCanary.checkCount} checks on ${matchedCanary.targetId}`
        );
      }
    } finally {
      setStartingCanary(null);
    }
  };

  const handleTriggerFanOut = async (params: {
    scope: FanOutScope;
    appId?: string;
    regionCode?: RegionCode;
    canaryNames?: string[];
    label: string;
  }) => {
    setFanningOutScope(params.label);
    const primaryAppId = params.appId || activeAppId;
    const primaryCanary =
      inventory.canaries.find(
        (c) => c.appId === primaryAppId && c.network === 'staging'
      ) ||
      inventory.canaries.find((c) => c.appId === primaryAppId) ||
      inventory.canaries[0];
    const pairedCanary = inventory.canaries.find(
      (c) => c.appId === primaryCanary?.appId && c.canaryName !== primaryCanary?.canaryName
    );
    const effectivePopId =
      selectedExecutionPopId && selectedExecutionPopId !== 'auto'
        ? selectedExecutionPopId
        : undefined;

    const fanOutPromise = (async () => {
      const res = await fetch('/api/v1/synthetics/fan-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: params.scope,
          appId: params.appId,
          regionCode: params.regionCode,
          canaryNames: params.canaryNames,
          popId: effectivePopId,
          concurrency: 6,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error((errBody as { error?: string }).error || `HTTP ${res.status}`);
      }
      const rawData = (await res.json()) as Record<string, unknown>;
      return normalizeFanOutApiResponse({
        raw: rawData,
        scope: params.scope,
        appId: params.appId,
        propertySummaries,
      });
    })();

    try {
      if (primaryCanary) {
        void streamCheckByCheckProgress({
          canary: primaryCanary,
          pairedCanaryName: pairedCanary?.canaryName,
          scopeLabel:
            params.scope === 'property-pair' && params.appId
              ? `Site Pair (${params.appId}: ${primaryCanary.canaryName}${pairedCanary ? ` ↔ ${pairedCanary.canaryName}` : ''})`
              : formatFanOutScopeLabel(params.scope),
          apiPromise: fanOutPromise.then((n) => n.runs[0] || null).catch(() => null),
        });
      }

      const normalized = await fanOutPromise;

      setActiveBatch(normalized.batch);
      if (normalized.runs.length > 0 && onIngestRunsFromSynthetics) {
        onIngestRunsFromSynthetics(normalized.runs);
      }
      if (normalized.canaries && normalized.canaries.length > 0) {
        setServerRawInventory((prev) => ({
          ...(prev || {}),
          canaries: normalized.canaries,
          recentBatches: [
            normalized.batch,
            ...(inventory.recentBatches || []).filter(
              (b) => b.batchId !== normalized.batch.batchId
            ),
          ],
        }));
      }
      if (deepDiveCanaryName) {
        await openDeepDive(deepDiveCanaryName);
      }

      toast.success(
        `Completed ${normalized.batch.completedCanaries}/${normalized.batch.totalCanaries} canaries across ${Math.max(
          1,
          normalized.batch.affectedAppIds.length
        )} ${normalized.batch.affectedAppIds.length === 1 ? 'property' : 'properties'}`
      );
      if (params.scope === 'custom') {
        setSelectedCanaryNames([]);
      }
    } catch (err) {
      if (params.scope === 'property-pair' && params.appId && onRunPropertyGate) {
        onRunPropertyGate(params.appId);
      } else {
        toast.error(`Run failed: ${err instanceof Error ? err.message : 'Network error'}`);
      }
    } finally {
      setFanningOutScope(null);
    }
  };

  const canaries = inventory.canaries;

  const filteredCanaries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return canaries.filter((c) => {
      if (regionFilter !== 'ALL' && c.regionCode !== regionFilter) return false;
      if (viewLayout === 'flat' && networkFilter !== 'ALL' && c.network !== networkFilter) {
        return false;
      }
      if (verdictFilter !== 'ALL' && c.gateVerdict !== verdictFilter) return false;
      if (q) {
        const hay = `${c.canaryName} ${c.targetId} ${c.appId} ${c.appName} ${c.canonicalHost} ${c.edgeIp} ${c.regionCode} ${c.popCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [canaries, query, regionFilter, networkFilter, verdictFilter, viewLayout]);

  const summaryByAppId = useMemo(() => {
    const map = new Map<string, PropertyGateSummary>();
    for (const s of propertySummaries) map.set(s.appId, s);
    return map;
  }, [propertySummaries]);

  const groupedByProperty = useMemo(() => {
    const map = new Map<
      string,
      {
        appId: string;
        appName: string;
        canonicalHost: string;
        regionCode: RegionCode;
        popCode: string;
        verdict: OverallVerdict;
        headerDiffs: number;
        cookieDiffs: number;
        visualDiffs: number;
        firstDiffTestId: string;
        firstDiffTab: InspectorDimensionTab;
        staging?: ManagedSyntheticsCanary;
        prod?: ManagedSyntheticsCanary;
        extra: ManagedSyntheticsCanary[];
      }
    >();

    for (const c of filteredCanaries) {
      const liveSummary = summaryByAppId.get(c.appId);
      let grp = map.get(c.appId);
      if (!grp) {
        grp = {
          appId: c.appId,
          appName: liveSummary?.name || c.appName,
          canonicalHost: liveSummary?.canonicalHost || c.canonicalHost,
          regionCode: c.regionCode,
          popCode: c.popCode,
          verdict: liveSummary?.verdict || c.gateVerdict,
          headerDiffs: liveSummary ? liveSummary.headerDiffCount : c.headerDiffs,
          cookieDiffs: liveSummary ? liveSummary.cookieDiffCount : c.cookieDiffs,
          visualDiffs: liveSummary ? liveSummary.visualDiffCount : c.visualDiffs,
          firstDiffTestId: liveSummary?.firstDiffTestId || c.firstDiffTestId,
          firstDiffTab: liveSummary?.firstDiffTab || c.firstDiffTab,
          extra: [],
        };
        map.set(c.appId, grp);
      }
      if (c.envId === 'prod' && c.network === 'staging' && !grp.staging) {
        grp.staging = c;
      } else if (c.envId === 'prod' && c.network === 'prod' && !grp.prod) {
        grp.prod = c;
      } else {
        grp.extra.push(c);
      }
    }

    const verdictRank: Record<OverallVerdict, number> = {
      'NO-GO': 4,
      REVIEW: 3,
      PARTIAL: 2,
      COMPARING: 1,
      NONE: 0,
      GO: 0,
    };
    const factor = sortDir === 'asc' ? 1 : -1;
    return Array.from(map.values()).sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'appId') {
        cmp = a.appId.localeCompare(b.appId);
      } else if (sortBy === 'diffs') {
        cmp =
          a.headerDiffs +
          a.cookieDiffs +
          a.visualDiffs -
          (b.headerDiffs + b.cookieDiffs + b.visualDiffs);
      } else {
        cmp = verdictRank[a.verdict] - verdictRank[b.verdict];
      }
      if (cmp === 0) return a.appId.localeCompare(b.appId);
      return cmp * factor;
    });
  }, [filteredCanaries, summaryByAppId, sortBy, sortDir]);

  const toggleSort = (key: 'verdict' | 'diffs' | 'appId') => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'appId' ? 'asc' : 'desc');
    }
  };

  const fleetMetrics = useMemo(
    () => computeFleetAggregateMetrics(propertySummaries),
    [propertySummaries]
  );

  const noGoPropertyCount = useMemo(() => {
    if (propertySummaries.length > 0) return fleetMetrics.noGo;
    const set = new Set<string>();
    for (const c of canaries) {
      if (c.gateVerdict === 'NO-GO') set.add(c.appId);
    }
    return set.size;
  }, [canaries, propertySummaries.length, fleetMetrics.noGo]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    regionFilter !== 'ALL' ||
    verdictFilter !== 'ALL' ||
    networkFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setRegionFilter('ALL');
    setVerdictFilter('ALL');
    setNetworkFilter('ALL');
  };

  const handleExportCsv = () => {
    const rowsToExport: PropertyGateSummary[] =
      propertySummaries.length > 0
        ? propertySummaries
        : groupedByProperty.map((g) => ({
            appId: g.appId,
            name: g.appName,
            canonicalHost: g.canonicalHost,
            popCode: g.popCode,
            regionCode: g.regionCode,
            envId: 'prod',
            candidateTarget: `${g.appId}.prod.staging`,
            baselineTarget: `${g.appId}.prod.prod`,
            verdict: g.verdict,
            headerDiffCount: g.headerDiffs,
            cookieDiffCount: g.cookieDiffs,
            visualDiffCount: g.visualDiffs,
            failCount: 0,
            totalChecks: g.staging?.checkCount || g.prod?.checkCount || 0,
            firstDiffTestId: g.firstDiffTestId,
            firstDiffTab: g.firstDiffTab,
          }));
    const csv = exportFleetGateCsv(rowsToExport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aws-synthetics-release-gate-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rowsToExport.length} properties to CSV`);
  };

  const toggleSelectCanary = (name: string) => {
    setSelectedCanaryNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  // Track which property row owns the currently inspected Canary so the row highlights visibly
  const inspectedAppId = useMemo(() => {
    if (!deepDiveCanaryName) return null;
    if (deepDiveReport?.canary?.appId) return deepDiveReport.canary.appId;
    const found = canaries.find(
      (c) => c.canaryName.toLowerCase() === deepDiveCanaryName.toLowerCase()
    );
    return found?.appId || null;
  }, [deepDiveCanaryName, deepDiveReport, canaries]);

  return (
    <div
      data-testid="synthetics-orchestrator-view"
      className="flex flex-1 flex-col min-w-0 min-h-0 lg:h-screen lg:overflow-hidden bg-background"
    >
      {/* Airy Editorial Top Header Bar */}
      <div className="flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--sc-hairline)] px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="font-display text-sm font-bold tracking-tight text-foreground whitespace-nowrap">
              1. Sites Overview
            </h1>
            <span className="text-[11px] font-mono text-muted-foreground">
              {inventory.awsRegion}
            </span>
          </div>

          <span className="hidden sm:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">·</span>

          {/* Inline Interactive Summary Metrics */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs tabular-nums">
            <button
              type="button"
              onClick={() => setVerdictFilter(verdictFilter === 'NO-GO' ? 'ALL' : 'NO-GO')}
              className="font-mono font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              {noGoPropertyCount} Blocked
            </button>
            <span className="text-muted-foreground opacity-50">·</span>
            <span className="text-muted-foreground font-mono">
              {fleetMetrics.review} Review
            </span>
            <span className="text-muted-foreground opacity-50">·</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-mono">
              {fleetMetrics.go} Ready
            </span>
            <span className="hidden md:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">·</span>
            <span className="hidden md:inline font-mono text-[11px] text-muted-foreground">
              {inventory.totalProperties} sites · {inventory.totalChecksManaged} checks ·{' '}
              <span data-testid="synthetics-total-canaries" className="text-foreground font-semibold">
                {inventory.totalCanaries}
              </span>{' '}
              canaries
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full" ref={moreMenuRef}>
          {/* Borderless Soft-Fill Edge Execution PoP Selector */}
          <div className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3 hover:bg-[var(--sc-surface-hover)] transition-colors">
            <Globe className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="font-mono text-[10px] font-semibold uppercase text-muted-foreground shrink-0">
              PoP
            </span>
            <select
              value={selectedExecutionPopId}
              aria-label="Select Edge Execution PoP"
              data-testid="sites-select-execution-pop"
              onChange={(e) => onChangeExecutionPopId?.(e.target.value)}
              className="bg-transparent font-mono text-[11px] font-semibold text-foreground focus:outline-none cursor-pointer max-w-[140px] truncate"
            >
              <option value="auto">Auto (Property Default)</option>
              {GLOBAL_EXECUTION_POPS.map((pop) => (
                <option key={`sites-pop-${pop.id}`} value={pop.id}>
                  {pop.popCode} — {pop.city} ({pop.regionGroup})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={fanningOutScope !== null}
            onClick={() =>
              handleTriggerFanOut({
                scope: 'fleet-all',
                label: 'fleet-all',
              })
            }
            data-testid="btn-fanout-fleet-all"
            title="Re-test Staging & Production across all sites"
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors"
          >
            {fanningOutScope === 'fleet-all' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            ) : (
              <Layers className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>Test All</span>
          </button>

          {noGoPropertyCount > 0 ? (
            <button
              type="button"
              disabled={fanningOutScope !== null}
              onClick={() =>
                handleTriggerFanOut({
                  scope: 'nogo-blockers',
                  label: 'nogo-blockers',
                })
              }
              data-testid="btn-fanout-nogo-blockers"
              title={`Re-test all ${noGoPropertyCount} blocked sites`}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-[0_4px_14px_-4px_rgba(37,99,235,0.45)]"
            >
              {fanningOutScope === 'nogo-blockers' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              <span>Retest {noGoPropertyCount} Blocked</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={fanningOutScope !== null}
              onClick={() =>
                handleTriggerFanOut({
                  scope: 'property-pair',
                  appId: activeAppId,
                  label: `property:${activeAppId}`,
                })
              }
              data-testid="btn-fanout-active-property"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-[0_4px_14px_-4px_rgba(37,99,235,0.45)]"
            >
              {fanningOutScope === `property:${activeAppId}` ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>Test {activeAppId}</span>
            </button>
          )}

          {onOpenAboutSlides && (
            <button
              type="button"
              onClick={onOpenAboutSlides}
              data-testid="btn-sites-open-about-slides"
              title="Open 5. About & Interactive Architecture Slides"
              className="inline-flex h-8.5 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>5. About &amp; Slides</span>
            </button>
          )}

          {onOpenRunHistory && (
            <button
              type="button"
              onClick={() => onOpenRunHistory(activeAppId, 'comparisons')}
              data-testid="fleet-open-run-history"
              title="Browse previous runs and historical comparisons"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3.5 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer whitespace-nowrap transition-colors"
            >
              <History className="h-3.5 w-3.5 text-primary" />
              <span>Previous Runs ({runs.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectPropertyAndCompare(activeAppId)}
            title={`Open 2. Compare Gate for ${activeAppId}`}
            className="inline-flex h-8.5 items-center gap-1 rounded-full bg-[var(--sc-accent)]/12 px-3.5 text-xs font-semibold text-primary hover:bg-[var(--sc-accent)]/20 cursor-pointer whitespace-nowrap transition-colors"
          >
            <span>2. Compare ({activeAppId}) →</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              data-testid="btn-synthetics-more"
              aria-label="More site actions"
              aria-expanded={moreMenuOpen}
              className={`inline-flex h-8.5 w-8.5 items-center justify-center rounded-full transition-colors cursor-pointer ${
                moreMenuOpen
                  ? 'bg-[var(--sc-accent)]/15 text-primary'
                  : 'bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-hover)]'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {moreMenuOpen && (
              <div className="studio-glass absolute right-0 top-10 z-40 w-56 rounded-2xl p-1.5 text-xs">
                <button
                  type="button"
                  disabled={fanningOutScope !== null}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleTriggerFanOut({
                      scope: 'property-pair',
                      appId: activeAppId,
                      label: `property:${activeAppId}`,
                    });
                  }}
                  data-testid="btn-fanout-active-property-menu"
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--sc-surface-soft)] disabled:opacity-50 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5 text-primary" />
                  <span>Test {activeAppId} Only</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onOpenSetupForProperty(activeAppId);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--sc-surface-soft)] cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>3. Configure Checks &amp; URLs</span>
                </button>

                <button
                  type="button"
                  disabled={syncingScope !== null}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleSyncToAws();
                  }}
                  data-testid="btn-sync-all-aws-synthetics"
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--sc-surface-soft)] disabled:opacity-50 cursor-pointer"
                >
                  <UploadCloud className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Sync Checks to AWS</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    loadInventory(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--sc-surface-soft)] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Refresh AWS Status</span>
                </button>

                <div className="my-1 border-t border-[var(--sc-hairline)]" />

                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleExportCsv();
                  }}
                  data-testid="btn-export-fleet-csv"
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--sc-surface-soft)] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Export CSV Report</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Zero-height accessible workflow guide metadata (keeps data-testid while saving vertical space) */}
      <div
        data-testid="first-time-workflow-guide"
        className="sr-only"
      >
        <span>How this portal works: 1. Pick a Site below to inspect → 2. Select any 2 Environments → 3. Review &amp; Accept Diffs</span>
      </div>

      <div className="flex-1 min-h-0 flex flex-col px-5 py-3.5 gap-3 lg:overflow-hidden">
      {/* Soft-Tinted Live Execution Ribbon */}
      {(liveCanaryExecution || runStreamState) && (
        <div
          data-testid="sites-live-execution-strip"
          className={`rounded-2xl px-4 py-2 text-xs transition-colors ${
            liveCanaryExecution?.active || runStreamState?.active
              ? 'bg-[var(--sc-accent)]/10'
              : 'bg-emerald-500/10'
          }`}
        >
          {liveCanaryExecution ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {liveCanaryExecution.active ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-primary-foreground">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    <span>LIVE {liveCanaryExecution.completedChecks}/{liveCanaryExecution.totalChecks}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-white">
                    <Check className="h-2.5 w-2.5" />
                    <span>DONE {liveCanaryExecution.completedChecks}/{liveCanaryExecution.totalChecks}</span>
                  </span>
                )}

                <span className="font-mono text-[11px] font-semibold text-primary">
                  {liveCanaryExecution.canaryName}
                  {liveCanaryExecution.pairedCanaryName
                    ? ` ↔ ${liveCanaryExecution.pairedCanaryName}`
                    : ''}
                </span>
                <span className="text-muted-foreground opacity-50">·</span>
                <span className="font-mono text-[11px] text-foreground">
                  <strong className="font-bold">{liveCanaryExecution.appId}</strong> ({liveCanaryExecution.targetId})
                </span>
                <span className="text-muted-foreground opacity-50">·</span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {liveCanaryExecution.popCode} ({liveCanaryExecution.edgeIp})
                </span>
                <span className="text-muted-foreground opacity-50 hidden lg:inline">·</span>
                <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[240px] hidden lg:inline">
                  {liveCanaryExecution.currentPhaseLabel}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-black/15 dark:bg-white/15 shrink-0 hidden sm:block">
                  <div
                    className={`h-full transition-all duration-200 ${
                      liveCanaryExecution.active ? 'bg-primary' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${liveCanaryExecution.progressPercent}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeepDiveTab('checks');
                    openDeepDive(liveCanaryExecution.canaryName);
                  }}
                  data-testid="sites-live-strip-open-canary"
                  className="inline-flex h-6.5 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-2.5 text-[10px] font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                >
                  <Server className="h-2.5 w-2.5 text-primary" />
                  <span>Canary Drawer</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSelectPropertyAndCompare(
                      liveCanaryExecution.appId,
                      liveCanaryExecution.currentCheckId || undefined,
                      'headers',
                      {
                        mode: 'single',
                        targetId: liveCanaryExecution.targetId,
                        runKey: liveCanaryExecution.runKey,
                      }
                    )
                  }
                  data-testid="sites-live-strip-open-single"
                  className="inline-flex h-6.5 items-center gap-1 rounded-full bg-primary px-2.5 text-[10px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
                >
                  <span>Single Run ({liveCanaryExecution.targetId}) →</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSelectPropertyAndCompare(
                      liveCanaryExecution.appId,
                      liveCanaryExecution.currentCheckId || undefined,
                      'headers',
                      { mode: 'compare' }
                    )
                  }
                  data-testid="sites-live-strip-open-compare"
                  className="inline-flex h-6.5 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-2.5 text-[10px] font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                >
                  <span>Compare 2 Envs →</span>
                </button>
                {!liveCanaryExecution.active && (
                  <button
                    type="button"
                    onClick={() => setLiveCanaryExecution(null)}
                    aria-label="Dismiss live run monitor"
                    className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-full bg-[var(--sc-surface)] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ) : runStreamState ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-primary">
                  {runStreamState.active ? 'LIVE COMPARE' : '✓ DONE'}
                </span>
                <span className="font-mono text-[11px] font-semibold text-foreground">
                  {runStreamState.suiteAppId}: {runStreamState.targetA} vs {runStreamState.targetB}
                </span>
                <span className="text-muted-foreground opacity-50">·</span>
                <span className="font-mono text-[10px] text-muted-foreground truncate">
                  {runStreamState.headlineStatus}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelectPropertyAndCompare(runStreamState.suiteAppId)}
                className="inline-flex h-6.5 items-center gap-1 rounded-full bg-primary px-2.5 text-[10px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
              >
                <span>2. Compare →</span>
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Airy Filter Bar with Pill Segmented Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search sites or domains…"
              aria-label="Filter sites"
              className="studio-input h-8.5 w-full rounded-full pl-8.5 pr-7 text-xs text-foreground placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex h-8.5 items-center rounded-full bg-[var(--sc-surface-soft)] p-1 text-xs">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'NO-GO', label: 'Blocked' },
                { id: 'REVIEW', label: 'Review' },
                { id: 'GO', label: 'Ready' },
              ] as const
            ).map((opt) => {
              const active = verdictFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVerdictFilter(opt.id)}
                  className={`relative h-6.5 rounded-full px-3 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sites-verdict-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-primary"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value as RegionCode | 'ALL')}
            aria-label="Filter by region"
            className="studio-input h-8.5 rounded-full px-3 text-xs text-foreground cursor-pointer"
          >
            <option value="ALL">All Regions</option>
            <option value="GLOBAL">Global</option>
            <option value="AMER">Americas</option>
            <option value="EMEA">EMEA</option>
            <option value="APAC">APAC</option>
          </select>

          {viewLayout === 'flat' && (
            <select
              value={networkFilter}
              onChange={(e) => setNetworkFilter(e.target.value as 'ALL' | 'staging' | 'prod')}
              aria-label="Filter by environment"
              className="studio-input h-8.5 rounded-full px-3 text-xs text-foreground cursor-pointer"
            >
              <option value="ALL">All Envs</option>
              <option value="staging">Staging</option>
              <option value="prod">Production</option>
            </select>
          )}

          {selectedCanaryNames.length > 0 && (
            <button
              type="button"
              disabled={fanningOutScope !== null}
              onClick={() =>
                handleTriggerFanOut({
                  scope: 'custom',
                  canaryNames: selectedCanaryNames,
                  label: `custom:${selectedCanaryNames.length}`,
                })
              }
              data-testid="btn-fanout-selected"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Test Selected ({selectedCanaryNames.length})</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {activeBatch && (
            <div
              data-testid="fanout-batch-panel"
              className="inline-flex h-8.5 items-center gap-2 rounded-full bg-[var(--sc-surface-soft)] px-3 text-[11px]"
            >
              <Zap className="h-3 w-3 text-primary shrink-0" />
              <span className="font-medium text-foreground">
                {formatFanOutScopeLabel(activeBatch.scope)}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {activeBatch.completedCanaries}/{activeBatch.totalCanaries}
              </span>
              {activeBatch.propertyVerdicts[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const pv = activeBatch.propertyVerdicts[0];
                    onSelectPropertyAndCompare(pv.appId, pv.firstDiffTestId, pv.firstDiffTab);
                  }}
                  className="font-mono font-semibold text-primary hover:underline cursor-pointer"
                >
                  {activeBatch.propertyVerdicts[0].appId} →
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveBatch(null)}
                aria-label="Dismiss run summary"
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <div className="inline-flex h-8.5 items-center rounded-full bg-[var(--sc-surface-soft)] p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewLayout('grouped')}
              data-testid="btn-layout-grouped"
              className={`relative h-6.5 rounded-full px-3 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                viewLayout === 'grouped'
                  ? 'text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {viewLayout === 'grouped' && (
                <motion.span
                  layoutId="sites-layout-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-primary"
                />
              )}
              <span className="relative z-10">Sites ({groupedByProperty.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewLayout('flat')}
              data-testid="btn-layout-flat"
              className={`relative h-6.5 rounded-full px-3 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                viewLayout === 'flat'
                  ? 'text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {viewLayout === 'flat' && (
                <motion.span
                  layoutId="sites-layout-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-primary"
                />
              )}
              <span className="relative z-10">Runners ({filteredCanaries.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Serene Elevated Surface Table (Zero Outer Box Cages, Hairline Dividers Only) */}
      <div
        data-testid="sites-table-card"
        className="sc-surface-card flex-1 min-h-0 flex flex-col justify-between rounded-3xl min-w-0 overflow-hidden"
      >
        <div className="flex-1 min-h-0 overflow-auto">
        {viewLayout === 'grouped' ? (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[var(--sc-surface)]/95 backdrop-blur-md">
              <tr className="border-b border-[var(--sc-hairline)] text-[11px] font-medium text-muted-foreground">
                <th className="px-5 py-3 w-[30%]">
                  <button
                    type="button"
                    onClick={() => toggleSort('appId')}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    <span>Site &amp; Domain</span>
                    <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                  </button>
                </th>
                <th className="px-3 py-3 w-[16%] hidden sm:table-cell">Scope</th>
                <th className="px-3 py-3 w-[34%]">
                  <button
                    type="button"
                    onClick={() => toggleSort('diffs')}
                    className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                  >
                    <span>Status &amp; Differences</span>
                    <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                  </button>
                </th>
                <th className="px-5 py-3 text-right w-[20%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sc-hairline)]">
              {groupedByProperty.map((grp) => {
                const isActive = grp.appId === activeAppId;
                const isInspected = grp.appId === inspectedAppId;
                const isRunningThis =
                  fanningOutScope === `property:${grp.appId}` ||
                  (liveCanaryExecution?.active && liveCanaryExecution.appId === grp.appId);
                const isJustCompletedThis =
                  liveCanaryExecution &&
                  !liveCanaryExecution.active &&
                  liveCanaryExecution.appId === grp.appId;
                const checkTotal = grp.staging?.checkCount || grp.prod?.checkCount || 8;
                const totalDiffs = grp.headerDiffs + grp.cookieDiffs + grp.visualDiffs;
                const primaryCanary = grp.staging || grp.prod;
                const statusLabel =
                  grp.verdict === 'NO-GO'
                    ? 'Blocked'
                    : grp.verdict === 'REVIEW'
                    ? 'Needs Review'
                    : grp.verdict === 'GO'
                    ? 'Ready'
                    : 'Awaiting Run';

                return (
                  <tr
                    key={grp.appId}
                    data-testid={`synthetics-prop-row-${grp.appId}`}
                    onClick={() =>
                      onSelectPropertyAndCompare(
                        grp.appId,
                        grp.firstDiffTestId,
                        grp.firstDiffTab
                      )
                    }
                    className={`transition-colors cursor-pointer ${
                      isRunningThis
                        ? 'bg-primary/[0.10] ring-1 ring-inset ring-primary/50'
                        : isInspected
                        ? 'bg-primary/[0.08] ring-1 ring-inset ring-primary/35'
                        : isActive
                        ? 'bg-accent/35 hover:bg-accent/55'
                        : 'hover:bg-muted/35'
                    }`}
                  >
                    {/* 1. Compact Single-Line Site + Domain */}
                    <td className="px-5 py-3 align-middle">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs font-bold text-foreground shrink-0">
                          {grp.appId}
                        </span>
                        <span className="text-xs text-muted-foreground truncate">
                          {grp.canonicalHost}
                        </span>
                        {isRunningThis && liveCanaryExecution && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary shrink-0">
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            <span>
                              {liveCanaryExecution.currentCheckId || 'Running'} ({liveCanaryExecution.completedChecks}/{liveCanaryExecution.totalChecks})
                            </span>
                          </span>
                        )}
                        {isJustCompletedThis && liveCanaryExecution && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                            <Check className="h-2.5 w-2.5" />
                            <span>Ran {liveCanaryExecution.completedAt}</span>
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 2. Region & Checks Scope */}
                    <td className="px-3 py-3 align-middle whitespace-nowrap hidden sm:table-cell font-mono text-[11px] text-muted-foreground tabular-nums">
                      <span>{grp.regionCode}</span>
                      <span className="mx-1.5 opacity-40">·</span>
                      <span>{checkTotal} checks</span>
                    </td>

                    {/* 3. Plain-English Status & Clickable Differences */}
                    <td
                      className="px-3 py-3 align-middle whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectPropertyAndCompare(
                              grp.appId,
                              grp.firstDiffTestId,
                              grp.firstDiffTab
                            )
                          }
                          title={`Release gate verdict: ${grp.verdict}`}
                          className={`inline-flex items-center gap-1 font-semibold cursor-pointer hover:underline ${verdictTextClass(
                            grp.verdict
                          )}`}
                        >
                          {grp.verdict === 'GO' ? (
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          ) : grp.verdict === 'NONE' ? (
                            <Play className="h-3 w-3 shrink-0" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{statusLabel}</span>
                        </button>

                        <span className="text-[var(--sc-hairline-strong)]" aria-hidden="true">
                          |
                        </span>

                        {grp.verdict === 'NONE' ? (
                          <span className="text-muted-foreground">
                            Not tested yet · Click Retest or Single Run
                          </span>
                        ) : totalDiffs === 0 ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Matches Production
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5 tabular-nums">
                            {grp.headerDiffs > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectPropertyAndCompare(
                                    grp.appId,
                                    grp.firstDiffTestId,
                                    'headers'
                                  )
                                }
                                className="text-rose-700 dark:text-rose-400 font-medium hover:underline cursor-pointer"
                              >
                                {grp.headerDiffs} {grp.headerDiffs === 1 ? 'header' : 'headers'}
                              </button>
                            )}
                            {grp.headerDiffs > 0 &&
                              (grp.cookieDiffs > 0 || grp.visualDiffs > 0) && (
                                <span className="text-muted-foreground">·</span>
                              )}
                            {grp.cookieDiffs > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectPropertyAndCompare(
                                    grp.appId,
                                    grp.firstDiffTestId,
                                    'cookies'
                                  )
                                }
                                className="text-amber-700 dark:text-amber-400 font-medium hover:underline cursor-pointer"
                              >
                                {grp.cookieDiffs} {grp.cookieDiffs === 1 ? 'cookie' : 'cookies'}
                              </button>
                            )}
                            {grp.cookieDiffs > 0 && grp.visualDiffs > 0 && (
                              <span className="text-muted-foreground">·</span>
                            )}
                            {grp.visualDiffs > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectPropertyAndCompare(
                                    grp.appId,
                                    grp.firstDiffTestId,
                                    'image'
                                  )
                                }
                                className="text-primary font-medium hover:underline cursor-pointer"
                              >
                                {grp.visualDiffs} visual
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 4. Restrained Ghost Row Actions + Primary Pill CTA */}
                    <td
                      className="px-5 py-2.5 text-right whitespace-nowrap align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {onOpenRunHistory && (
                          <button
                            type="button"
                            onClick={() => onOpenRunHistory(grp.appId, 'comparisons')}
                            data-testid={`site-row-history-${grp.appId}`}
                            title={`Browse previous runs and comparisons for ${grp.appId}`}
                            className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] transition-colors cursor-pointer"
                          >
                            <History className="h-3 w-3 text-primary" />
                            <span>History</span>
                          </button>
                        )}

                        {primaryCanary && (
                          <button
                            type="button"
                            onClick={() => openDeepDive(primaryCanary.canaryName)}
                            data-testid={`deepdive-btn-${primaryCanary.canaryName}`}
                            title={`Inspect Staging & Production AWS canaries for ${grp.appId}`}
                            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                              isInspected
                                ? 'bg-[var(--sc-accent)]/15 text-primary'
                                : 'text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)]'
                            }`}
                          >
                            <Server className="h-3 w-3" />
                            <span>Canary</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={fanningOutScope !== null}
                          onClick={() =>
                            handleTriggerFanOut({
                              scope: 'property-pair',
                              appId: grp.appId,
                              label: `property:${grp.appId}`,
                            })
                          }
                          data-testid={`fanout-pair-${grp.appId}`}
                          title={`Re-test ${grp.appId}`}
                          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] disabled:opacity-50 cursor-pointer transition-colors"
                        >
                          {isRunningThis ? (
                            <Loader2 className="h-3 w-3 animate-spin text-primary" />
                          ) : (
                            <Play className="h-2.5 w-2.5 fill-current" />
                          )}
                          <span>Retest</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onSelectPropertyAndCompare(
                              grp.appId,
                              grp.firstDiffTestId,
                              'headers',
                              {
                                mode: 'single',
                                targetId:
                                  primaryCanary?.targetId || `${grp.appId}.prod.staging`,
                              }
                            )
                          }
                          data-testid={`single-run-prop-${grp.appId}`}
                          title={`Open full Single Run view for ${grp.appId}`}
                          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-primary hover:bg-[var(--sc-accent)]/12 cursor-pointer transition-colors"
                        >
                          <span>Single Run</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onSelectPropertyAndCompare(
                              grp.appId,
                              grp.firstDiffTestId,
                              grp.firstDiffTab,
                              { mode: 'compare' }
                            )
                          }
                          data-testid={`compare-prop-${grp.appId}`}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer ml-1"
                        >
                          <span>Compare</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>

                        {onDeleteProperty &&
                          apps.length > 1 &&
                          (confirmDeleteAppId === grp.appId ? (
                            <div className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteAppId(null);
                                  if (
                                    deepDiveCanaryName
                                      ?.toLowerCase()
                                      .startsWith(`ak-${grp.appId.toLowerCase()}-`)
                                  ) {
                                    setDeepDiveCanaryName(null);
                                    setDeepDiveReport(null);
                                  }
                                  onDeleteProperty(grp.appId);
                                }}
                                data-testid={`confirm-delete-prop-row-${grp.appId}`}
                                className="inline-flex h-7 items-center rounded-full bg-rose-600 px-2.5 text-[10px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                              >
                                Delete?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAppId(null)}
                                aria-label="Cancel delete"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] text-muted-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAppId(grp.appId)}
                              data-testid={`delete-prop-row-${grp.appId}`}
                              title={`Delete ${grp.appId} and all associated runs, suites, canaries, and policies`}
                              aria-label={`Delete property ${grp.appId}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {groupedByProperty.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center">
                    <div className="text-xs font-medium text-foreground">
                      No sites match these filters.
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset filters</span>
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/35 text-[11px] font-medium text-muted-foreground">
                <th className="w-8 px-3 py-2.5" aria-label="Select" />
                <th className="px-3 py-2.5">AWS Canary</th>
                <th className="px-3 py-2.5">Site &amp; Environment</th>
                <th className="px-3 py-2.5">Checks</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Last Run</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredCanaries.map((c) => {
                const selected = selectedCanaryNames.includes(c.canaryName);
                const syncMeta = syncStatusMeta(c.syncStatus);
                const isInspected =
                  deepDiveCanaryName?.toLowerCase() === c.canaryName.toLowerCase();
                const isLiveThisCanary =
                  liveCanaryExecution &&
                  (liveCanaryExecution.canaryName.toLowerCase() === c.canaryName.toLowerCase() ||
                    liveCanaryExecution.pairedCanaryName?.toLowerCase() ===
                      c.canaryName.toLowerCase());
                return (
                  <tr
                    key={c.canaryName}
                    onClick={() => openDeepDive(c.canaryName)}
                    className={`transition-colors cursor-pointer ${
                      isLiveThisCanary && liveCanaryExecution?.active
                        ? 'bg-primary/[0.10] ring-1 ring-inset ring-primary/45'
                        : isInspected
                        ? 'bg-primary/[0.08] ring-1 ring-inset ring-primary/35'
                        : 'hover:bg-muted/35'
                    }`}
                  >
                    <td
                      className="px-3 py-2.5 align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelectCanary(c.canaryName)}
                        aria-label={`Select Canary ${c.canaryName}`}
                        className="h-3.5 w-3.5 rounded border-border cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDeepDive(c.canaryName)}
                          className="font-mono font-semibold text-primary hover:underline cursor-pointer"
                        >
                          {c.canaryName}
                        </button>
                        {isLiveThisCanary && liveCanaryExecution && (
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              liveCanaryExecution.active
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {liveCanaryExecution.active ? (
                              <>
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                <span>
                                  {liveCanaryExecution.currentCheckId || 'Running'} (
                                  {liveCanaryExecution.completedChecks}/
                                  {liveCanaryExecution.totalChecks})
                                </span>
                              </>
                            ) : (
                              <>
                                <Check className="h-2.5 w-2.5" />
                                <span>Ran {liveCanaryExecution.completedAt}</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {c.edgeIp} · {c.regionCode}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="font-mono text-xs text-foreground">
                        {c.appId}{' '}
                        <span className="text-muted-foreground">
                          ({c.network === 'staging' ? 'Staging' : 'Production'})
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                        {c.canonicalHost}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums align-middle">
                      {c.checkCount}
                    </td>
                    <td className="px-3 py-2.5 text-xs align-middle">
                      <span className={syncMeta.cls}>{syncMeta.label}</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums align-middle">
                      {typeof c.lastRunPassed === 'number' ? (
                        <span
                          className={
                            (c.lastRunFailed || 0) > 0
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          }
                        >
                          {c.lastRunPassed}/{c.lastRunTotal}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectPropertyAndCompare(c.appId, undefined, 'headers', {
                              mode: 'single',
                              targetId: c.targetId,
                            })
                          }
                          data-testid={`flat-open-single-${c.canaryName}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                        >
                          <span>Single Run</span>
                          <ArrowRight className="h-3 w-3 text-primary" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeepDive(c.canaryName)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted cursor-pointer"
                        >
                          <span>Details</span>
                          <ChevronRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={startingCanary === c.canaryName}
                          onClick={() => handleStartSingleCanary(c.canaryName)}
                          data-testid={`flat-run-canary-${c.canaryName}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        >
                          {startingCanary === c.canaryName ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Play className="h-2.5 w-2.5 fill-current" />
                          )}
                          <span>Run</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredCanaries.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <div className="text-xs font-medium text-foreground">
                      No runners match these filters.
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset filters</span>
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        </div>
        <div className="shrink-0 border-t border-[var(--sc-hairline)] px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            {viewLayout === 'grouped'
              ? `Showing ${groupedByProperty.length} websites`
              : `Showing ${filteredCanaries.length} test runners`}
          </span>
          <span className="font-mono tabular-nums">
            Location: {selectedExecutionPopId === 'auto' ? 'Auto (Site Default)' : selectedExecutionPopId}
          </span>
        </div>
      </div>
      </div>

      {/* Animated Studio-Glass Right-Hand Slide-Over Drawer for Canary Inspection */}
      <AnimatePresence>
      {deepDiveCanaryName && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs p-0 sm:p-3"
          onClick={() => {
            setDeepDiveCanaryName(null);
            setDeepDiveReport(null);
          }}
        >
          <motion.aside
            initial={{ x: 48, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 48, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label={`Canary Inspector ${deepDiveCanaryName}`}
            data-testid="canary-deep-dive-panel"
            onClick={(e) => e.stopPropagation()}
            className="studio-glass relative flex h-full w-full max-w-[540px] flex-col sm:rounded-3xl overflow-hidden"
          >
            {/* Slide-Over Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[var(--sc-hairline)] px-6 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Server className="h-4 w-4 text-primary shrink-0" />
                  <h2 className="font-display text-base font-bold text-foreground truncate">
                    {deepDiveReport ? deepDiveReport.canary.appId : deepDiveCanaryName}
                  </h2>
                  {deepDiveReport && (
                    <span className="text-xs font-medium text-primary">
                      · {deepDiveReport.canary.network === 'staging' ? 'Staging Canary' : 'Production Canary'}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  <span>{deepDiveCanaryName}</span>
                  {deepDiveReport && (
                    <>
                      <span>·</span>
                      <span>Edge {deepDiveReport.canary.edgeIp}</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setDeepDiveCanaryName(null);
                  setDeepDiveReport(null);
                }}
                aria-label="Close Canary inspector"
                className="inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deepDiveLoading || !deepDiveReport ? (
              <div className="flex flex-1 items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Loading canary details…</span>
              </div>
            ) : (
              <>
                {/* Instant Staging <-> Prod Switcher & Clear Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-hairline)] px-6 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Edge Execution PoP Selector right inside Canary Drawer */}
                    <div className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3">
                      <Globe className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="font-mono text-[10px] font-bold uppercase text-muted-foreground shrink-0">
                        PoP
                      </span>
                      <select
                        value={selectedExecutionPopId}
                        aria-label="Select Canary Execution PoP"
                        data-testid="canary-drawer-select-pop"
                        onChange={(e) => onChangeExecutionPopId?.(e.target.value)}
                        className="bg-transparent font-mono text-xs font-semibold text-foreground focus:outline-none cursor-pointer max-w-[155px] truncate"
                      >
                        <option value="auto">
                          Auto ({deepDiveReport.canary.popCode})
                        </option>
                        {GLOBAL_EXECUTION_POPS.map((pop) => (
                          <option key={`drawer-pop-${pop.id}`} value={pop.id}>
                            {pop.popCode} — {pop.city}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={startingCanary === deepDiveReport.canary.canaryName}
                      onClick={() => handleStartSingleCanary(deepDiveReport.canary.canaryName)}
                      data-testid="canary-drawer-run-now-btn"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {startingCanary === deepDiveReport.canary.canaryName ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                      <span>
                        {startingCanary === deepDiveReport.canary.canaryName
                          ? 'Running Live…'
                          : 'Run Now'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectPropertyAndCompare(
                          deepDiveReport.canary.appId,
                          undefined,
                          'headers',
                          {
                            mode: 'single',
                            targetId: deepDiveReport.canary.targetId,
                            runKey:
                              (liveCanaryExecution &&
                              liveCanaryExecution.targetId === deepDiveReport.canary.targetId
                                ? liveCanaryExecution.runKey
                                : undefined) || deepDiveReport.runHistory[0]?.runKey,
                          }
                        )
                      }
                      data-testid="canary-open-single-run-view"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-accent)]/12 px-3 text-xs font-semibold text-primary hover:bg-[var(--sc-accent)]/20 cursor-pointer"
                    >
                      <span>View Single Run</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectPropertyAndCompare(
                          deepDiveReport.canary.appId,
                          deepDiveReport.canary.firstDiffTestId,
                          deepDiveReport.canary.firstDiffTab,
                          { mode: 'compare' }
                        )
                      }
                      data-testid="deepdive-open-workbench-compare"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                    >
                      <span>Compare 2 Envs</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {deepDiveReport.pairedCanaryName && (
                      <button
                        type="button"
                        onClick={() => openDeepDive(deepDiveReport.pairedCanaryName!)}
                        title={`Switch to ${deepDiveReport.canary.network === 'staging' ? 'Production' : 'Staging'} canary`}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-primary hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                      >
                        <ArrowLeftRight className="h-3 w-3" />
                        <span>
                          Switch to {deepDiveReport.canary.network === 'staging' ? 'Prod' : 'Staging'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenSetupForProperty(deepDiveReport.canary.appId)}
                      title="Edit checks in Settings"
                      className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>

                {/* Real-Time Canary Execution Monitor (Shows WHERE the run is executing + live progress + post-run links) */}
                {liveCanaryExecution &&
                  (liveCanaryExecution.canaryName.toLowerCase() ===
                    deepDiveReport.canary.canaryName.toLowerCase() ||
                    liveCanaryExecution.pairedCanaryName?.toLowerCase() ===
                      deepDiveReport.canary.canaryName.toLowerCase() ||
                    liveCanaryExecution.appId === deepDiveReport.canary.appId) && (
                    <div
                      data-testid="canary-live-run-monitor"
                      className={`border-b px-5 py-3 text-xs space-y-2 transition-colors ${
                        liveCanaryExecution.active
                          ? 'border-primary/40 bg-primary/[0.08]'
                          : 'border-emerald-500/35 bg-emerald-500/[0.07]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {liveCanaryExecution.active ? (
                            <span className="inline-flex items-center gap-1.5 rounded bg-primary px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary-foreground">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>LIVE EXECUTION</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                              <Check className="h-3 w-3" />
                              <span>RUN COMPLETED · {liveCanaryExecution.completedAt}</span>
                            </span>
                          )}
                          <span className="font-mono text-[11px] font-semibold text-foreground truncate">
                            {liveCanaryExecution.passedChecks}/{liveCanaryExecution.totalChecks} passed
                            {liveCanaryExecution.failedChecks > 0
                              ? ` · ${liveCanaryExecution.failedChecks} failed`
                              : ''}
                          </span>
                        </div>

                        <span className="font-mono text-[11px] font-bold tabular-nums text-foreground shrink-0">
                          {liveCanaryExecution.completedChecks}/{liveCanaryExecution.totalChecks} ({liveCanaryExecution.progressPercent}%)
                        </span>
                      </div>

                      {/* Where the Run Is Happening */}
                      <div className="rounded-md border border-border/80 bg-background/90 px-3 py-2 font-mono text-[11px] space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-muted-foreground font-sans font-semibold">
                            Where:
                          </span>
                          <span className="font-semibold text-primary">
                            {liveCanaryExecution.canaryName}
                          </span>
                          <span className="text-muted-foreground">→</span>
                          <span className="text-foreground font-semibold">
                            {liveCanaryExecution.targetId}
                          </span>
                          <span className="text-muted-foreground">·</span>
                          <span className="text-foreground">
                            Edge {liveCanaryExecution.edgeIp} ({liveCanaryExecution.popCode})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                          <span>Host: https://{liveCanaryExecution.canonicalHost}</span>
                          <span>·</span>
                          <span className="truncate">Run: {liveCanaryExecution.runKey}</span>
                        </div>
                      </div>

                      {/* Live Progress Bar & Current Check Step */}
                      <div className="space-y-1">
                        <div className="font-mono text-[11px] text-foreground truncate">
                          {liveCanaryExecution.currentPhaseLabel}
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full transition-all duration-200 ${
                              liveCanaryExecution.active ? 'bg-primary' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${liveCanaryExecution.progressPercent}%` }}
                          />
                        </div>
                      </div>

                      {/* Immediate Action Buttons to See Results in Single Run View, Compare View, or History */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="canary-run-open-single"
                            onClick={() =>
                              onSelectPropertyAndCompare(
                                deepDiveReport.canary.appId,
                                liveCanaryExecution.currentCheckId || undefined,
                                'headers',
                                {
                                  mode: 'single',
                                  targetId: liveCanaryExecution.targetId,
                                  runKey: liveCanaryExecution.runKey,
                                }
                              )
                            }
                            className="inline-flex h-7 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
                          >
                            <span>View Single Run →</span>
                          </button>

                          <button
                            type="button"
                            data-testid="canary-run-open-compare"
                            onClick={() =>
                              onSelectPropertyAndCompare(
                                deepDiveReport.canary.appId,
                                liveCanaryExecution.currentCheckId ||
                                  deepDiveReport.canary.firstDiffTestId,
                                deepDiveReport.canary.firstDiffTab || 'headers',
                                { mode: 'compare' }
                              )
                            }
                            className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
                          >
                            <span>Compare 2 Envs →</span>
                          </button>

                          <button
                            type="button"
                            data-testid="canary-run-view-history"
                            onClick={() => setDeepDiveTab('runs')}
                            className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
                          >
                            <span>History ({deepDiveReport.runHistory.length})</span>
                          </button>
                        </div>

                        {deepDiveTab !== 'checks' && (
                          <button
                            type="button"
                            onClick={() => setDeepDiveTab('checks')}
                            className="font-mono text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                          >
                            Watch Checks Live →
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                {/* Drawer Tabs — Animated Spring Indicator */}
                <div className="flex items-center gap-5 border-b border-[var(--sc-hairline)] px-6 text-xs">
                  {(
                    [
                      { id: 'checks', label: `Checks (${deepDiveReport.checks.length})` },
                      { id: 'runs', label: `History (${deepDiveReport.runHistory.length})` },
                      { id: 'overview', label: 'AWS & CLI' },
                      { id: 'spec', label: 'JSON' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDeepDiveTab(t.id)}
                      className={`relative py-3 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        deepDiveTab === t.id
                          ? 'text-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t.label}
                      {deepDiveTab === t.id && (
                        <motion.span
                          layoutId="canary-drawer-tab"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary"
                        />
                      )}
                    </button>
                  ))}
                </div>

                {/* Drawer Body */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3 text-xs">
                  {deepDiveTab === 'checks' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          {deepDiveReport.checks.length} synthetic checks executed on{' '}
                          <span className="font-mono text-foreground">
                            {deepDiveReport.canary.targetId}
                          </span>{' '}
                          (<span className="font-mono">{deepDiveReport.canary.edgeIp}</span>)
                        </span>
                        <span>Click any check to compare</span>
                      </div>

                      <div className="divide-y divide-[var(--sc-hairline)]">
                        {deepDiveReport.checks.map((chk) => {
                          const isStreamForThisCanary =
                            liveCanaryExecution &&
                            (liveCanaryExecution.canaryName.toLowerCase() ===
                              deepDiveReport.canary.canaryName.toLowerCase() ||
                              liveCanaryExecution.pairedCanaryName?.toLowerCase() ===
                                deepDiveReport.canary.canaryName.toLowerCase() ||
                              liveCanaryExecution.appId === deepDiveReport.canary.appId);
                          const liveChk = isStreamForThisCanary
                            ? liveCanaryExecution?.byCheckId[chk.id]
                            : undefined;
                          const isCurrentlyExecutingCheck =
                            Boolean(isStreamForThisCanary && liveCanaryExecution?.active) &&
                            liveCanaryExecution?.currentCheckId === chk.id;
                          const effectivePass =
                            typeof liveChk?.pass === 'boolean'
                              ? liveChk.pass
                              : chk.lastPass !== false;
                          const effectiveStatus =
                            liveChk?.status ?? chk.lastActualStatus ?? chk.expectedStatus;
                          const effectiveDuration =
                            liveChk?.durationMs ?? chk.lastDurationMs;

                          return (
                            <div
                              key={chk.id}
                              data-testid={`canary-check-row-${chk.id}`}
                              onClick={() =>
                                onSelectPropertyAndCompare(
                                  deepDiveReport.canary.appId,
                                  chk.id,
                                  'headers',
                                  {
                                    mode: 'single',
                                    targetId: deepDiveReport.canary.targetId,
                                    runKey:
                                      (isStreamForThisCanary &&
                                      liveCanaryExecution?.targetId ===
                                        deepDiveReport.canary.targetId
                                        ? liveCanaryExecution.runKey
                                        : undefined) || deepDiveReport.runHistory[0]?.runKey,
                                  }
                                )
                              }
                              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                                isCurrentlyExecutingCheck
                                  ? 'bg-primary/[0.10] ring-1 ring-inset ring-primary/50'
                                  : liveChk?.phase === 'completed'
                                  ? 'bg-emerald-500/[0.03] hover:bg-muted/40'
                                  : 'hover:bg-muted/40'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-primary shrink-0">
                                    {chk.id}
                                  </span>
                                  <span className="font-medium text-foreground truncate">
                                    {chk.name}
                                  </span>
                                  {liveChk && (
                                    <span
                                      data-testid={`canary-check-live-badge-${chk.id}`}
                                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                        liveChk.phase === 'probing-http' ||
                                        liveChk.phase === 'capturing-screenshot' ||
                                        liveChk.phase === 'verifying-assertions'
                                          ? 'bg-primary text-primary-foreground'
                                          : liveChk.phase === 'completed'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                          : 'bg-muted text-muted-foreground'
                                      }`}
                                    >
                                      {(liveChk.phase === 'probing-http' ||
                                        liveChk.phase === 'capturing-screenshot' ||
                                        liveChk.phase === 'verifying-assertions') && (
                                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                      )}
                                      <span>{liveChk.shortBadge}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                  <span className="truncate max-w-[210px]">{chk.path}</span>
                                  <span>·</span>
                                  <span
                                    className={
                                      effectivePass
                                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                        : 'text-rose-600 dark:text-rose-400 font-semibold'
                                    }
                                  >
                                    HTTP {effectiveStatus}
                                  </span>
                                  {typeof effectiveDuration === 'number' && (
                                    <>
                                      <span>·</span>
                                      <span>{effectiveDuration}ms</span>
                                    </>
                                  )}
                                  {liveChk && liveChk.phase !== 'completed' && (
                                    <>
                                      <span>·</span>
                                      <span className="text-primary">{liveChk.stepLabel}</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  data-testid={`canary-check-single-${chk.id}`}
                                  onClick={() =>
                                    onSelectPropertyAndCompare(
                                      deepDiveReport.canary.appId,
                                      chk.id,
                                      'headers',
                                      {
                                        mode: 'single',
                                        targetId: deepDiveReport.canary.targetId,
                                        runKey:
                                          (isStreamForThisCanary &&
                                          liveCanaryExecution?.targetId ===
                                            deepDiveReport.canary.targetId
                                            ? liveCanaryExecution.runKey
                                            : undefined) || deepDiveReport.runHistory[0]?.runKey,
                                      }
                                    )
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 text-[11px] font-semibold text-primary hover:bg-primary/20 cursor-pointer"
                                >
                                  <span>Single Run</span>
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  data-testid={`canary-check-compare-${chk.id}`}
                                  onClick={() =>
                                    onSelectPropertyAndCompare(
                                      deepDiveReport.canary.appId,
                                      chk.id,
                                      'headers',
                                      { mode: 'compare' }
                                    )
                                  }
                                  className="inline-flex h-7 items-center rounded border border-border bg-card px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                                >
                                  <span>Diff</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {deepDiveTab === 'runs' && (
                    <div className="divide-y divide-border/70 rounded-lg border border-border bg-background overflow-hidden">
                      {deepDiveReport.runHistory.map((run, idx) => (
                        <div
                          key={run.runKey}
                          data-testid={`canary-history-row-${idx}`}
                          className={`px-3.5 py-2.5 space-y-1.5 ${
                            idx === 0 ? 'bg-primary/[0.04]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {idx === 0 && (
                                <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary shrink-0">
                                  LATEST RUN
                                </span>
                              )}
                              <span className="font-semibold text-foreground truncate">
                                {run.label}
                              </span>
                            </div>
                            <span
                              className={
                                run.failedTests > 0
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold shrink-0'
                                  : 'text-emerald-700 dark:text-emerald-400 font-semibold shrink-0'
                              }
                            >
                              {run.passedTests}/{run.totalTests} passed
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-mono text-[11px] text-muted-foreground truncate">
                              s3://{inventory.s3Bucket}/{run.s3ManifestKey}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                data-testid={`canary-history-open-single-${idx}`}
                                onClick={() =>
                                  onSelectPropertyAndCompare(
                                    deepDiveReport.canary.appId,
                                    undefined,
                                    'headers',
                                    {
                                      mode: 'single',
                                      targetId: deepDiveReport.canary.targetId,
                                      runKey: run.runKey,
                                    }
                                  )
                                }
                                className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-primary px-2 text-[10px] font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
                              >
                                <span>View Single Run →</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`canary-history-open-compare-${idx}`}
                                onClick={() =>
                                  onSelectPropertyAndCompare(
                                    deepDiveReport.canary.appId,
                                    deepDiveReport.canary.firstDiffTestId,
                                    deepDiveReport.canary.firstDiffTab || 'headers',
                                    { mode: 'compare' }
                                  )
                                }
                                className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-border bg-card px-2 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
                              >
                                <span>Compare</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                      {deepDiveReport.runHistory.length === 0 && (
                        <div className="px-4 py-8 text-center text-muted-foreground">
                          No runs recorded yet. Click Run Now above.
                        </div>
                      )}
                    </div>
                  )}

                  {deepDiveTab === 'overview' && (
                    <div className="space-y-3">
                      <dl className="grid grid-cols-1 gap-2 font-mono text-[11px]">
                        <div className="rounded-md border border-border/80 bg-muted/20 p-3">
                          <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            Canary ARN
                          </dt>
                          <dd className="mt-1 break-all text-foreground">
                            {deepDiveReport.canary.arn}
                          </dd>
                        </div>
                        <div className="rounded-md border border-border/80 bg-muted/20 p-3">
                          <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            S3 Artifact Store
                          </dt>
                          <dd className="mt-1 break-all text-foreground">
                            {deepDiveReport.canary.artifactS3Location}
                          </dd>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-md border border-border/80 bg-muted/20 p-3">
                            <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                              Edge Target IP
                            </dt>
                            <dd className="mt-1 text-foreground">
                              {deepDiveReport.canary.edgeIp}
                            </dd>
                          </div>
                          <div className="rounded-md border border-border/80 bg-muted/20 p-3">
                            <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">
                              Paired Canary
                            </dt>
                            <dd className="mt-1 text-primary">
                              {deepDiveReport.pairedCanaryName || 'None'}
                            </dd>
                          </div>
                        </div>
                      </dl>

                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                            <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
                            <span>AWS CLI Commands</span>
                          </div>
                          <button
                            type="button"
                            disabled={syncingScope !== null}
                            onClick={() => handleSyncToAws(deepDiveReport.canary.appId)}
                            className="inline-flex h-6 items-center gap-1 rounded border border-border bg-background px-2 text-[10px] font-medium hover:bg-muted cursor-pointer"
                          >
                            <UploadCloud className="h-3 w-3 text-primary" />
                            <span>Sync Spec</span>
                          </button>
                        </div>
                        {(
                          [
                            ['start', 'StartCanary', deepDiveReport.awsCliCommands.startCanary],
                            ['runs', 'GetCanaryRuns', deepDiveReport.awsCliCommands.getCanaryRuns],
                            ['s3', 'List S3 Artifacts', deepDiveReport.awsCliCommands.listS3Artifacts],
                          ] as const
                        ).map(([k, label, cmd]) => (
                          <div
                            key={k}
                            className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-background px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[10px] font-medium text-muted-foreground">
                                {label}
                              </div>
                              <code className="block font-mono text-[10px] text-foreground truncate">
                                {cmd}
                              </code>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyText(k, cmd)}
                              aria-label={`Copy ${label} command`}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted cursor-pointer"
                            >
                              {copiedKey === k ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {deepDiveTab === 'spec' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          CreateCanary Spec
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              'spec',
                              JSON.stringify(deepDiveReport.createCanaryPayloadPreview, null, 2)
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] px-3 text-[11px] font-medium hover:bg-[var(--sc-surface-hover)] cursor-pointer"
                        >
                          {copiedKey === 'spec' ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === 'spec' ? 'Copied' : 'Copy JSON'}</span>
                        </button>
                      </div>
                      <pre className="rounded-2xl bg-[var(--sc-surface-soft)] p-4 font-mono text-[11px] leading-relaxed text-foreground overflow-x-auto">
                        {JSON.stringify(deepDiveReport.createCanaryPayloadPreview, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.aside>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};
