import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Maximize2,
  Pencil,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { ComparisonItem, TestResult } from '../engine/types';
import { generateReproduceCurl } from '../engine/rules';
import { buildCheckMcpCallPayload } from '../engine/mcpProtocol';
import {
  buildScreenshotFallbackUrl,
  normalizeEdgeScreenshotUrl,
  resolveLiveScreenshotUrl,
} from '../engine/domScreenshotRenderer';
import {
  buildItemizedVisualAnalysis,
  classifyVisualVerdictFromPixelDiff,
  describeVisualDiffLogically,
  renderBrowserDiffHeatmapDataUrl,
  type ItemizedVisualFinding,
  type MeasuredBoxSpec,
  type MeasuredVisualDiffResult,
} from '../engine/pixelDiff';
import {
  cleanHumanVisualSummary,
  filterEvidenceKeys,
  InspectorDimensionTab,
  resolveSafeAreaLabel,
} from '../engine/workbenchModel';
import {
  DEFAULT_TEMPLATE_CONFIG,
  TestCaseDefinition,
} from '../config/template.config';
import { getCatchpointTypeMeta } from '../engine/catchpointCatalog';
import { getScriptEngineMeta } from '../engine/scriptTemplates';
import {
  TargetEndpointProfile,
  buildTopologyCurlCommand,
  formatHeaderKeyValueLine,
  resolveEndpointUrlForPath,
} from '../engine/targetRoutingModel';

export { cleanHumanVisualSummary };

export interface LiveProbeBadgeInfo {
  at: string;
  count: number;
  candMs: number;
  baseMs?: number;
  status: number;
  screenshotRevision?: number;
  screenshotUrl?: string | null;
  aiJudged?: boolean;
  aiVerdict?: 'same' | 'minor' | 'different';
  aiAffectedArea?: string;
  aiShortCallout?: string;
  aiSummary?: string;
}

export interface EvidenceInspectorPaneProps {
  item?: ComparisonItem;
  testDef?: TestCaseDefinition;
  activeTab: InspectorDimensionTab;
  onChangeTab: (tab: InspectorDimensionTab) => void;
  compareMode: 'compare' | 'single';
  candidateLabel: string;
  baselineLabel: string;
  candidateProfile?: TargetEndpointProfile;
  baselineProfile?: TargetEndpointProfile;
  acceptedRulesKinds: string[];
  acceptedCookies: string[];
  acceptedVisualTests: string[];
  acceptedVisualParamIds?: string[];
  ignoreAcceptedDiffs: boolean;
  onToggleAcceptHeader: (field: string) => void;
  onToggleAcceptCookie: (cookieName: string) => void;
  onToggleAcceptVisual: (testId: string, driftingParamIds?: string[]) => void;
  onToggleAcceptVisualParam?: (
    testId: string,
    paramId: string,
    allDriftingParamIds: string[]
  ) => void;
  onMeasuredVisualDiff?: (testId: string, measured: MeasuredVisualDiffResult) => void;
  onRerunCheck: (testId: string) => void;
  onRunAiJudge: (testId: string) => void;
  isRerunningTestId: string | null;
  isRunningAiTestId: string | null;
  lastProbe?: LiveProbeBadgeInfo;
  appId: string;
  configuredSuites?: TestCaseDefinition[];
  onRunLiveDiff?: () => void;
  onCloneCheck?: (testId: string) => void;
  onEditCheck?: (testId: string) => void;
  onPrevCheck?: () => void;
  onNextCheck?: () => void;
  hasPrevCheck?: boolean;
  hasNextCheck?: boolean;
  vlmComparisonReport?: {
    source: 'gemini' | 'k8s-fallback';
    badgeLabel: 'Gemini' | 'K8s Fallback';
    model: string;
    report: string;
    parsed: {
      summary: string;
      textChanges: string;
      layoutAndVisuals: string;
      severity: 'NONE' | 'MINOR' | 'MAJOR';
    };
  };
}

const KEY_HEADERS_ORDER = [
  'location',
  'cache-control',
  'x-check-cacheable',
  'x-cache',
  'content-type',
  'x-sfdc-content-source',
  'strict-transport-security',
  'x-akamai-request-id',
  'vary',
];

function collectHeaderKeys(
  cand?: TestResult,
  base?: TestResult
): string[] {
  const seen = new Set<string>();
  const all: string[] = [];
  for (const k of KEY_HEADERS_ORDER) {
    if (
      cand?.capturedHeaders?.[k] !== undefined ||
      base?.capturedHeaders?.[k] !== undefined
    ) {
      seen.add(k);
      all.push(k);
    }
  }
  const extra = new Set([
    ...Object.keys(cand?.capturedHeaders || {}),
    ...Object.keys(base?.capturedHeaders || {}),
  ]);
  for (const k of Array.from(extra).sort()) {
    const low = k.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      all.push(k);
    }
  }
  return all;
}

function collectCookieKeys(cand?: TestResult, base?: TestResult): string[] {
  return Array.from(
    new Set([
      ...Object.keys(cand?.capturedCookies || {}),
      ...Object.keys(base?.capturedCookies || {}),
    ])
  ).sort();
}

function resolveStageScreenshotSrc(params: {
  rawUrl: string;
  stage: 0 | 1 | 2;
  retryNonce: number;
  targetUrl?: string;
}): string {
  const { rawUrl, stage, retryNonce, targetUrl } = params;
  if (!rawUrl) return '';
  if (stage === 0) {
    const cleanEdge = normalizeEdgeScreenshotUrl(rawUrl);
    return retryNonce
      ? buildScreenshotFallbackUrl(cleanEdge, { targetUrl, nonce: retryNonce })
      : cleanEdge;
  }
  if (stage === 1) {
    return buildScreenshotFallbackUrl(rawUrl, { targetUrl, nonce: retryNonce || Date.now() });
  }
  return '';
}

export const EvidenceInspectorPane: React.FC<EvidenceInspectorPaneProps> = ({
  item,
  testDef,
  activeTab,
  onChangeTab,
  compareMode,
  candidateLabel,
  baselineLabel,
  candidateProfile,
  baselineProfile,
  acceptedRulesKinds,
  acceptedCookies,
  acceptedVisualTests,
  acceptedVisualParamIds = [],
  ignoreAcceptedDiffs,
  onToggleAcceptHeader,
  onToggleAcceptCookie,
  onToggleAcceptVisual,
  onToggleAcceptVisualParam,
  onMeasuredVisualDiff,
  onRerunCheck,
  onRunAiJudge,
  isRerunningTestId,
  isRunningAiTestId,
  lastProbe,
  appId,
  configuredSuites,
  onRunLiveDiff,
  onCloneCheck,
  onEditCheck,
  onPrevCheck,
  onNextCheck,
  hasPrevCheck,
  hasNextCheck,
  vlmComparisonReport,
}) => {
  const [headerFilter, setHeaderFilter] = useState<'diffs' | 'all'>('all');
  const [headerQuery, setHeaderQuery] = useState('');
  const [cookieFilter, setCookieFilter] = useState<'diffs' | 'all'>('all');
  const [cookieQuery, setCookieQuery] = useState('');
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [visualMode, setVisualMode] = useState<'wipe' | 'side' | 'heatmap'>('side');
  const [wipePercent, setWipePercent] = useState(50);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [fallbackStageA, setFallbackStageA] = useState<0 | 1 | 2>(0);
  const [fallbackStageB, setFallbackStageB] = useState<0 | 1 | 2>(0);
  const [retryNonceA, setRetryNonceA] = useState<number>(0);
  const [retryNonceB, setRetryNonceB] = useState<number>(0);
  const [highlightedZoneIndex, setHighlightedZoneIndex] = useState<number | null>(null);
  const [pinnedZoneIndex, setPinnedZoneIndex] = useState<number | null>(null);
  const [heatmapOverlayMode, setHeatmapOverlayMode] = useState<'pixel-heatmap' | 'zone-boxes'>('pixel-heatmap');
  const [heatmapDataUrl, setHeatmapDataUrl] = useState<string | null>(null);
  const [liveMeasuredState, setLiveMeasuredState] = useState<{
    pairKey: string;
    diff: MeasuredVisualDiffResult;
    measureBoxDeltas: (boxes: MeasuredBoxSpec[]) => Record<string, number>;
  } | null>(null);
  const onMeasuredVisualDiffRef = React.useRef(onMeasuredVisualDiff);
  onMeasuredVisualDiffRef.current = onMeasuredVisualDiff;

  const cand = item?.candidateResult;
  const base = item?.baselineResult;

  const curlSnippet = useMemo(() => {
    if (!cand) return '';
    if (candidateProfile) {
      const pathOrUrl = testDef?.path || item?.url || cand.url;
      const candCurl = buildTopologyCurlCommand(candidateProfile, pathOrUrl);
      if (compareMode === 'compare' && baselineProfile) {
        const baseCurl = buildTopologyCurlCommand(baselineProfile, pathOrUrl);
        return `${candCurl}\n# Baseline (${baselineProfile.tier} · ${baselineProfile.provider}):\n# ${baseCurl}`;
      }
      return candCurl;
    }
    return generateReproduceCurl(cand);
  }, [cand, candidateProfile, baselineProfile, compareMode, testDef?.path, item?.url]);

  const mcpCallSnippet = useMemo(() => {
    if (!item) return '';
    return buildCheckMcpCallPayload({
      appId,
      testId: item.testId,
      candidateTarget: `${appId}.prod.staging`,
      baselineTarget: `${appId}.prod.prod`,
    });
  }, [appId, item]);

  React.useEffect(() => {
    setFallbackStageA(0);
    setFallbackStageB(0);
    setRetryNonceA(0);
    setRetryNonceB(0);
    setHighlightedZoneIndex(null);
    setPinnedZoneIndex(null);
    setLiveMeasuredState(null);
  }, [item?.testId, appId, lastProbe?.screenshotRevision]);

  const copyWithFeedback = (cellKey: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCellKey(cellKey);
    setTimeout(() => {
      setCopiedCellKey((curr) => (curr === cellKey ? null : curr));
    }, 1400);
  };

  const functionalDiffs = item?.functionalDiffs || [];
  const cookieDiffs = item?.cookieDiffs || [];

  const headerKeys = cand
    ? collectHeaderKeys(cand, compareMode === 'compare' ? base : undefined)
    : [];
  const cookieKeys = cand
    ? collectCookieKeys(cand, compareMode === 'compare' ? base : undefined)
    : [];

  const sortedHeaderKeys = [...headerKeys].sort((a, b) => {
    const diffA = functionalDiffs.some((d) => d.field?.toLowerCase() === a.toLowerCase()) ? 1 : 0;
    const diffB = functionalDiffs.some((d) => d.field?.toLowerCase() === b.toLowerCase()) ? 1 : 0;
    return diffB - diffA;
  });
  const headerKeysByFilter = sortedHeaderKeys.filter((key) => {
    if (compareMode === 'single' || headerFilter === 'all') return true;
    return functionalDiffs.some(
      (d) =>
        d.field?.toLowerCase() === key.toLowerCase() ||
        d.kind.toLowerCase() === key.toLowerCase()
    );
  });
  const visibleHeaderKeys = filterEvidenceKeys({
    keys: headerKeysByFilter,
    query: headerQuery,
    candValues: cand?.capturedHeaders,
    baseValues: compareMode === 'compare' ? base?.capturedHeaders : undefined,
  });

  const sortedCookieKeys = [...cookieKeys].sort((a, b) => {
    const diffA = cookieDiffs.some((d) => d.field?.toLowerCase() === a.toLowerCase()) ? 1 : 0;
    const diffB = cookieDiffs.some((d) => d.field?.toLowerCase() === b.toLowerCase()) ? 1 : 0;
    return diffB - diffA;
  });
  const cookieKeysByFilter = sortedCookieKeys.filter((key) => {
    if (compareMode === 'single' || cookieFilter === 'all') return true;
    return cookieDiffs.some(
      (d) => d.field?.toLowerCase() === key.toLowerCase()
    );
  });
  const visibleCookieKeys = filterEvidenceKeys({
    keys: cookieKeysByFilter,
    query: cookieQuery,
    candValues: cand?.capturedCookies,
    baseValues: compareMode === 'compare' ? base?.capturedCookies : undefined,
  });

  const unacceptedHeaderCount = ignoreAcceptedDiffs
    ? functionalDiffs.filter((d) => !d.accepted).length
    : functionalDiffs.length;
  const unacceptedCookieCount = ignoreAcceptedDiffs
    ? cookieDiffs.filter((d) => !d.accepted).length
    : cookieDiffs.length;
  const hasVisualDiff =
    compareMode === 'compare' &&
    (item?.visualResult?.verdict === 'different' ||
      item?.visualResult?.verdict === 'minor');

  const rawSideAUrl = !item || !cand
    ? ''
    : cand.screenshotUrl && !cand.screenshotUrl.startsWith('data:image/svg+xml')
      ? cand.screenshotUrl
      : resolveLiveScreenshotUrl({
          appId,
          testId: item.testId,
          testName: item.testName,
          url: item.url,
          side: 'A',
          httpStatus: cand.actualStatus,
          revision: lastProbe?.screenshotRevision ?? cand.screenshotRevision,
        });

  const sideBStatus = base?.actualStatus ?? 200;
  const rawSideBUrl = !item
    ? ''
    : base?.screenshotUrl && !base.screenshotUrl.startsWith('data:image/svg+xml')
      ? base.screenshotUrl
      : resolveLiveScreenshotUrl({
          appId,
          testId: item.testId,
          testName: item.testName,
          url: item.url,
          side: 'B',
          httpStatus: sideBStatus,
          revision: lastProbe?.screenshotRevision ?? base?.screenshotRevision,
        });

  const sideAConsentImg = rawSideAUrl
    ? resolveStageScreenshotSrc({
        rawUrl: rawSideAUrl,
        stage: fallbackStageA,
        retryNonce: retryNonceA,
        targetUrl: item?.url || '',
      })
    : '';
  const sideBConsentImg = rawSideBUrl
    ? resolveStageScreenshotSrc({
        rawUrl: rawSideBUrl,
        stage: fallbackStageB,
        retryNonce: retryNonceB,
        targetUrl: item?.url || '',
      })
    : '';

  const handleImgErrorA = () => {
    setFallbackStageA((prev) => {
      if (prev === 0) {
        setRetryNonceA(Date.now());
        return 1;
      }
      return 2;
    });
  };

  const handleImgErrorB = () => {
    setFallbackStageB((prev) => {
      if (prev === 0) {
        setRetryNonceB(Date.now());
        return 1;
      }
      return 2;
    });
  };

  const isSideAUnavailable =
    fallbackStageA === 2 ||
    !sideAConsentImg ||
    sideAConsentImg.startsWith('data:image/svg+xml');
  const isSideBUnavailable =
    fallbackStageB === 2 ||
    !sideBConsentImg ||
    sideBConsentImg.startsWith('data:image/svg+xml');

  const currentPairKey = `${item?.testId || ''}:::${sideAConsentImg}:::${sideBConsentImg}`;
  const activeMeasuredDiff =
    compareMode === 'compare' &&
    liveMeasuredState &&
    liveMeasuredState.pairKey === currentPairKey
      ? liveMeasuredState.diff
      : null;
  const activeMeasureBoxDeltas =
    compareMode === 'compare' &&
    liveMeasuredState &&
    liveMeasuredState.pairKey === currentPairKey
      ? liveMeasuredState.measureBoxDeltas
      : null;

  const storedPixelDiff = item?.visualResult?.pixelDiffPercent ?? cand?.pixelDiffPercent ?? 0;
  // Ground truth: ALWAYS trust real pixel measurement of the actual two rendered screenshots
  // over stale 0.0% manifest/run metadata so the portal can NEVER lie when images visibly differ.
  const effectivePixelDiff = activeMeasuredDiff
    ? activeMeasuredDiff.pixelDiffPercent
    : storedPixelDiff;
  const resolvedChangedBox =
    activeMeasuredDiff
      ? activeMeasuredDiff.changedBox
      : item?.visualResult?.changedBox ??
        cand?.changedBox ??
        item?.visualResult?.differences?.find((d) => d.severity !== 'match')?.box ??
        null;
  const resolvedZones =
    activeMeasuredDiff?.zones ?? item?.visualResult?.zones ?? cand?.zones ?? null;

  const liveLogicalExplanation = useMemo(() => {
    if (!activeMeasuredDiff || !item || !cand) return null;
    return describeVisualDiffLogically({
      pixelDiffPercent: activeMeasuredDiff.pixelDiffPercent,
      changedBox: activeMeasuredDiff.changedBox,
      zones: activeMeasuredDiff.zones,
      candidateLabel,
      baselineLabel,
      pageName: item.testName,
      url: item.url,
      candidateStatus: cand.actualStatus,
      baselineStatus: base?.actualStatus,
    });
  }, [
    activeMeasuredDiff,
    candidateLabel,
    baselineLabel,
    item,
    cand,
    base?.actualStatus,
  ]);

  const visualVerdict = activeMeasuredDiff
    ? classifyVisualVerdictFromPixelDiff(activeMeasuredDiff.pixelDiffPercent)
    : item?.visualResult?.verdict || 'same';
  const rawArea = liveLogicalExplanation?.affectedArea || item?.visualResult?.affectedArea || '';
  const safeArea = resolveSafeAreaLabel(rawArea, visualVerdict);

  const humanSummary = cleanHumanVisualSummary(
    liveLogicalExplanation?.summary || item?.visualResult?.summary,
    {
      pixelDiffPercent: effectivePixelDiff,
      changedBox: resolvedChangedBox,
      zones: resolvedZones,
      candidateLabel,
      baselineLabel,
      pageName: item?.testName || '',
      url: item?.url || '',
      candidateStatus: cand?.actualStatus ?? 200,
      baselineStatus: base?.actualStatus,
    }
  );
  const isVisualAccepted = item ? acceptedVisualTests.includes(item.testId) : false;

  const functionalDiffSummary = useMemo(() => {
    if (!item?.functionalDiffs || item.functionalDiffs.length === 0) return undefined;
    return item.functionalDiffs
      .slice(0, 2)
      .map((d) => `${d.field}: ${d.candidateValue || '—'} vs ${d.baselineValue || '—'}`)
      .join('; ');
  }, [item?.functionalDiffs]);

  const itemizedFindings: ItemizedVisualFinding[] = useMemo(() => {
    if (!item || !cand) return [];
    const baseInput = {
      pixelDiffPercent: effectivePixelDiff,
      changedBox: resolvedChangedBox,
      zones: resolvedZones,
      candidateLabel,
      baselineLabel,
      pageName: item.testName,
      url: item.url,
      candidateStatus: cand.actualStatus,
      baselineStatus: base?.actualStatus,
      testType: cand.testType || testDef?.testType,
      functionalDiffSummary,
      cookieDiffCount: (item.cookieDiffs || []).length,
    };

    // Pass 1: derive the page-specific dynamic AI validation parameters and their boxes
    const initialDraft = buildItemizedVisualAnalysis(baseInput);

    // Pass 2: if we have live browser RGBA frames for Side A & Side B, measure exact real pixel
    // delta inside every single dynamic parameter's bounding box so no row ever lies
    const measuredBoxDeltas = activeMeasureBoxDeltas
      ? activeMeasureBoxDeltas(
          initialDraft.map((f) => ({ id: f.id, box: f.box }))
        )
      : null;

    const generated = measuredBoxDeltas
      ? buildItemizedVisualAnalysis({ ...baseInput, boxDeltas: measuredBoxDeltas })
      : initialDraft;

    const rawDiffs = item.visualResult?.differences || [];
    const hasAiInventedParams =
      rawDiffs.length >= 2 &&
      rawDiffs.some(
        (d) =>
          (d.parameterOrigin === 'bedrock-nova-lite' ||
            d.parameterOrigin === 'gemini-multimodal') &&
          Boolean(d.region && d.stagingObservation)
      );

    // If Bedrock Nova Lite or Gemini Multimodal returned genuine page-invented parameters,
    // display them AND ground every parameter's delta/severity against the real measured pixels
    if (hasAiInventedParams) {
      const normalizedAi = rawDiffs.map((d, idx) => {
        const fb = generated[idx] || generated[0];
        const id = d.id || fb?.id || `ai-param-${idx + 1}`;
        const box = d.box || fb?.box || { x: 0, y: Math.min(80, idx * 20), w: 100, h: 20 };
        return {
          id,
          region: d.region || fb?.region || `AI Criterion ${idx + 1}`,
          rationale: d.rationale || fb?.rationale,
          parameterOrigin: d.parameterOrigin,
          severity: d.severity || fb?.severity || 'minor',
          stagingObservation: d.stagingObservation || fb?.stagingObservation || 'Observed live DOM state',
          prodObservation: d.prodObservation || fb?.prodObservation || 'Baseline DOM state',
          description: d.description || fb?.description || humanSummary,
          impact: d.impact || fb?.impact || 'Visual layout comparison finding',
          zoneDeltaPct:
            typeof d.zoneDeltaPct === 'number'
              ? d.zoneDeltaPct
              : fb?.zoneDeltaPct ?? effectivePixelDiff,
          box,
          accepted: d.accepted,
        };
      });

      if (activeMeasureBoxDeltas) {
        const aiBoxDeltas = activeMeasureBoxDeltas(
          normalizedAi.map((f) => ({ id: f.id, box: f.box }))
        );
        return normalizedAi.map((f) => {
          const realDelta = aiBoxDeltas[f.id];
          if (typeof realDelta === 'number' && !Number.isNaN(realDelta)) {
            const groundedSeverity: 'major' | 'minor' | 'match' =
              realDelta > 10
                ? 'major'
                : realDelta > 0.8
                ? f.severity === 'major'
                  ? 'major'
                  : 'minor'
                : 'match';
            return {
              ...f,
              zoneDeltaPct: realDelta,
              severity: groundedSeverity,
            };
          }
          return f;
        });
      }
      return normalizedAi;
    }

    return generated.map((g, idx) => ({
      ...g,
      accepted: rawDiffs[idx]?.accepted ?? g.accepted,
    }));
  }, [
    item,
    cand,
    effectivePixelDiff,
    resolvedChangedBox,
    resolvedZones,
    activeMeasureBoxDeltas,
    candidateLabel,
    baselineLabel,
    base?.actualStatus,
    testDef?.testType,
    functionalDiffSummary,
    humanSummary,
  ]);

  const driftingVisualParamIds = useMemo(
    () => itemizedFindings.filter((f) => f.severity !== 'match').map((f) => f.id),
    [itemizedFindings]
  );

  const acceptedParamSet = useMemo(() => {
    const s = new Set<string>(acceptedVisualParamIds);
    if (isVisualAccepted) {
      for (const id of driftingVisualParamIds) s.add(id);
    }
    return s;
  }, [acceptedVisualParamIds, isVisualAccepted, driftingVisualParamIds]);

  const unacceptedDriftParamCount = useMemo(
    () => driftingVisualParamIds.filter((id) => !acceptedParamSet.has(id)).length,
    [driftingVisualParamIds, acceptedParamSet]
  );

  const diffBox =
    resolvedChangedBox ??
    itemizedFindings.find((d) => d.severity !== 'match')?.box;

  const activeHighlightedFinding =
    highlightedZoneIndex !== null ? itemizedFindings[highlightedZoneIndex] : null;

  React.useEffect(() => {
    if (
      !item ||
      activeTab !== 'image' ||
      isSideAUnavailable ||
      isSideBUnavailable ||
      !sideAConsentImg ||
      !sideBConsentImg
    ) {
      setHeatmapDataUrl(null);
      return;
    }
    let cancelled = false;
    const pairKey = `${item.testId}:::${sideAConsentImg}:::${sideBConsentImg}`;
    void renderBrowserDiffHeatmapDataUrl(sideAConsentImg, sideBConsentImg).then((res) => {
      if (!cancelled) {
        setHeatmapDataUrl(res?.heatmapDataUrl || null);
        if (res?.diff && compareMode === 'compare') {
          setLiveMeasuredState({
            pairKey,
            diff: res.diff,
            measureBoxDeltas: res.measureBoxDeltas,
          });
          // Sync real measured pixel diff upward so Check Queue (V! badge) & Release Gate stay 100% truthful
          onMeasuredVisualDiffRef.current?.(item.testId, res.diff);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    compareMode,
    item,
    sideAConsentImg,
    sideBConsentImg,
    isSideAUnavailable,
    isSideBUnavailable,
  ]);

  if (!item || !cand) {
    return (
      <section className="flex flex-1 items-center justify-center p-6 sm:p-10">
        <div className="sc-surface-card w-full max-w-xl rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
              Awaiting Live Comparison Run
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight text-foreground">
              Ready to Compare Candidate vs. Production ({appId})
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Execute a live check to capture HTTP headers, cookies, redirect chains, and side-by-side DOM screenshots.
            </p>
          </div>

          {configuredSuites && configuredSuites.length > 0 && (
            <div className="rounded-2xl bg-[var(--sc-surface-soft)] p-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <span className="font-semibold uppercase tracking-wider text-foreground">
                  Configured Suite Checks ({configuredSuites.length})
                </span>
                <span>Headers · Cookies · Visual</span>
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
                {configuredSuites.slice(0, 6).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-primary shrink-0">
                        {t.id}
                      </span>
                      <span className="font-medium text-foreground truncate">
                        {t.name}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground truncate max-w-[180px]">
                      {t.path}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {onRunLiveDiff ? (
              <button
                type="button"
                onClick={onRunLiveDiff}
                data-testid="empty-inspector-run-diff-btn"
                className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-[0_6px_16px_-4px_rgba(37,99,235,0.45)] hover:opacity-95 cursor-pointer transition-opacity"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Run Live Diff Now</span>
              </button>
            ) : null}
            <span className="font-mono text-[11px] text-muted-foreground">
              100% live edge probe
            </span>
          </div>
        </div>
      </section>
    );
  }

  const isRerunningThis =
    isRerunningTestId === item.testId || isRerunningTestId === 'ALL';
  const isAiRunning = isRunningAiTestId === item.testId;

  const resolvedTestType = cand.testType || testDef?.testType;
  const typeMeta = getCatchpointTypeMeta(resolvedTestType);
  const stepResults = cand.transactionStepResults || [];
  const assertions = cand.assertionResults || [];
  const failedAssertionCount = assertions.filter((a) => !a.passed).length;
  const hasComplexFlowTelemetry = Boolean(
    stepResults.length > 0 ||
      cand.scriptResult ||
      testDef?.customScript?.trim() ||
      cand.dnsResult ||
      cand.sslResult ||
      cand.networkResult
  );

  const tabs: Array<{
    id: InspectorDimensionTab;
    label: string;
    count?: number | string;
  }> = [
    {
      id: 'headers',
      label: 'Headers',
      count:
        compareMode === 'single'
          ? headerKeys.length
          : unacceptedHeaderCount + failedAssertionCount > 0
          ? unacceptedHeaderCount + failedAssertionCount
          : undefined,
    },
    {
      id: 'cookies',
      label: 'Cookies',
      count:
        compareMode === 'single'
          ? cookieKeys.length
          : unacceptedCookieCount > 0
          ? unacceptedCookieCount
          : undefined,
    },
    {
      id: 'image',
      label: compareMode === 'single' ? 'Screenshot' : 'Visual',
      count: compareMode === 'compare' && hasVisualDiff ? '!' : undefined,
    },
    {
      id: 'flow',
      label: hasComplexFlowTelemetry ? 'Steps & Flow' : 'Flow',
      count:
        stepResults.length > 0
          ? `${stepResults.length}s`
          : cand.redirectChain?.length || 1,
    },
  ];

  const candMs = cand.httpFlowSummary?.totalDurationMs ?? cand.durationMs;
  const baseMs = base?.httpFlowSummary?.totalDurationMs ?? base?.durationMs;

  return (
    <section
      aria-label="Evidence inspector"
      className="flex flex-1 flex-col bg-transparent min-w-0 lg:min-h-0 lg:h-full lg:overflow-hidden"
    >
      {/* Tier 1: Translucent Check Identity, Gates & Actions */}
      <div className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)]/80 backdrop-blur-xl px-4 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 min-h-7">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="font-mono text-xs font-bold text-primary shrink-0">
              {item.testId}
            </span>
            <h2 className="font-display text-sm font-semibold text-foreground truncate max-w-[200px] xl:max-w-[280px]">
              {item.testName}
            </h2>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums shrink-0 ${
                cand.actualStatus >= 400
                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
              }`}
            >
              HTTP {cand.actualStatus}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums shrink-0">
              {candMs}ms{compareMode === 'compare' && baseMs ? ` vs ${baseMs}ms` : ''}
            </span>
            <span className="text-[var(--sc-hairline-strong)] hidden sm:inline">·</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground min-w-0">
              <span className="font-semibold text-foreground">
                {cand.httpMethod || testDef?.httpMethod || typeMeta.defaultMethod}
              </span>
              <span className="truncate max-w-[180px] xl:max-w-[240px] text-muted-foreground">
                {item.url}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(item.url);
                  setCopiedUrl(true);
                  setTimeout(() => setCopiedUrl(false), 1400);
                }}
                aria-label="Copy target URL"
                title="Copy target URL"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer shrink-0 transition-colors"
              >
                {copiedUrl ? (
                  <Check className="h-2.5 w-2.5 text-emerald-600" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
              </button>
            </span>

            {candidateProfile && (
              <span data-testid="inspector-topology-summary" className="sr-only">
                {compareMode === 'single' ? 'Target:' : 'Env A:'}{' '}
                {candidateProfile.label || candidateProfile.provider}{' '}
                {resolveEndpointUrlForPath(candidateProfile, testDef?.path || item.url)}
                {compareMode === 'compare' && baselineProfile
                  ? ` vs Env B: ${baselineProfile.label || baselineProfile.provider} ${resolveEndpointUrlForPath(
                      baselineProfile,
                      testDef?.path || item.url
                    )}`
                  : ''}
              </span>
            )}

            {/* Inline Compact Gate Pills */}
            <div
              data-testid="page-verification-profile"
              className="hidden 2xl:inline-flex items-center gap-1 text-[10px] font-mono ml-1"
            >
              <button
                type="button"
                onClick={() => onChangeTab('headers')}
                className={`inline-flex items-center rounded-full px-2 py-0.5 cursor-pointer transition-colors ${
                  compareMode === 'single' || unacceptedHeaderCount === 0
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                Hdr {compareMode === 'single' ? headerKeys.length : unacceptedHeaderCount === 0 ? '✓' : unacceptedHeaderCount}
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('cookies')}
                className={`inline-flex items-center rounded-full px-2 py-0.5 cursor-pointer transition-colors ${
                  compareMode === 'single' || unacceptedCookieCount === 0
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                Cki {compareMode === 'single' ? cookieKeys.length : unacceptedCookieCount === 0 ? '✓' : unacceptedCookieCount}
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('image')}
                className={`inline-flex items-center rounded-full px-2 py-0.5 cursor-pointer transition-colors ${
                  compareMode === 'single' || unacceptedDriftParamCount === 0 || effectivePixelDiff <= 0.1
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                }`}
              >
                {compareMode === 'single' ? '1280×760' : `UI ${effectivePixelDiff.toFixed(1)}%`}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(onPrevCheck || onNextCheck) && (
              <div className="inline-flex items-center rounded-full bg-[var(--sc-surface-soft)] p-0.5">
                <button
                  type="button"
                  onClick={onPrevCheck}
                  disabled={!hasPrevCheck}
                  data-testid="btn-prev-check"
                  aria-label="Previous check"
                  title="Previous check (K)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground disabled:opacity-35 cursor-pointer transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onNextCheck}
                  disabled={!hasNextCheck}
                  data-testid="btn-next-check"
                  aria-label="Next check"
                  title="Next check (J)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground disabled:opacity-35 cursor-pointer transition-colors"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onRerunCheck(item.testId)}
              disabled={isRerunningThis}
              data-testid="btn-rerun-check"
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3 text-[11px] font-medium text-foreground disabled:opacity-60 whitespace-nowrap cursor-pointer transition-colors"
            >
              <RotateCw
                className={`h-3 w-3 text-primary ${isRerunningThis ? 'animate-spin' : ''}`}
              />
              <span>Re-run</span>
            </button>

            {onCloneCheck && (
              <button
                type="button"
                onClick={() => onCloneCheck(item.testId)}
                data-testid="inspector-clone-check-btn"
                title={`Clone check ${item.testId}`}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-2.5 text-[11px] font-medium text-foreground whitespace-nowrap cursor-pointer transition-colors"
              >
                <Copy className="h-3 w-3 text-muted-foreground" />
                <span>Clone</span>
              </button>
            )}

            {onEditCheck && (
              <button
                type="button"
                onClick={() => onEditCheck(item.testId)}
                data-testid="inspector-edit-check-btn"
                title={`Configure check ${item.testId} in Settings`}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-2.5 text-[11px] font-medium text-foreground whitespace-nowrap cursor-pointer transition-colors"
              >
                <Pencil className="h-3 w-3 text-muted-foreground" />
                <span>Edit</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(curlSnippet);
                setCopiedCurl(true);
                setTimeout(() => setCopiedCurl(false), 1800);
              }}
              data-testid="btn-copy-curl"
              title="Copy zero-secret cURL --resolve command"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-2.5 text-[11px] font-medium text-foreground whitespace-nowrap cursor-pointer transition-colors"
            >
              {copiedCurl ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
              <span>{copiedCurl ? 'Copied' : 'cURL'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(mcpCallSnippet);
                setCopiedMcp(true);
                setTimeout(() => setCopiedMcp(false), 1800);
              }}
              data-testid="btn-copy-mcp"
              title="Copy MCP JSON-RPC 2.0 inspect_check_evidence request"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-2.5 text-[11px] font-medium text-foreground whitespace-nowrap cursor-pointer transition-colors"
            >
              {copiedMcp ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
              <span>{copiedMcp ? 'Copied' : 'MCP'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tier 2: Full-width Dimension Tab Strip + Inline Filters */}
      <div className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)]/55 backdrop-blur-md px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Evidence dimensions" className="flex items-center gap-6 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeTab(tab.id)}
                  data-testid={`inspector-tab-${tab.id}`}
                  className={`relative inline-flex items-center gap-1.5 py-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'font-semibold text-foreground'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className="font-mono text-[11px] tabular-nums text-primary font-semibold">
                      {tab.count}
                    </span>
                  )}
                  {active && (
                    <motion.span
                      layoutId="inspector-dim-tab"
                      transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {activeTab === 'headers' && (
            <div className="flex flex-wrap items-center gap-2 py-1.5">
              <div className="relative w-44 sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={headerQuery}
                  onChange={(e) => setHeaderQuery(e.target.value)}
                  placeholder="Filter headers…"
                  aria-label="Filter headers"
                  data-testid="inspector-header-search"
                  className="studio-input h-7.5 w-full rounded-full pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground"
                />
                {headerQuery && (
                  <button
                    type="button"
                    onClick={() => setHeaderQuery('')}
                    aria-label="Clear header search"
                    className="absolute right-2.5 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {compareMode === 'single' ? (
                <span className="inline-flex h-7 items-center rounded-full bg-[var(--sc-surface-soft)] px-3 font-mono text-[11px] font-semibold text-foreground">
                  All Captured ({headerKeys.length})
                </span>
              ) : (
                <div className="inline-flex h-7.5 items-center rounded-full bg-[var(--sc-surface-soft)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setHeaderFilter('diffs')}
                    className={`h-6.5 rounded-full px-2.5 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      headerFilter === 'diffs'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Diffs ({item.functionalDiffs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeaderFilter('all')}
                    className={`h-6.5 rounded-full px-2.5 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      headerFilter === 'all'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    All ({headerKeys.length})
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'cookies' && (
            <div className="flex flex-wrap items-center gap-2 py-1.5">
              <div className="relative w-44 sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={cookieQuery}
                  onChange={(e) => setCookieQuery(e.target.value)}
                  placeholder="Filter cookies…"
                  aria-label="Filter cookies"
                  data-testid="inspector-cookie-search"
                  className="studio-input h-7.5 w-full rounded-full pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground"
                />
                {cookieQuery && (
                  <button
                    type="button"
                    onClick={() => setCookieQuery('')}
                    aria-label="Clear cookie search"
                    className="absolute right-2.5 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {compareMode === 'single' ? (
                <span className="inline-flex h-7 items-center rounded-full bg-[var(--sc-surface-soft)] px-3 font-mono text-[11px] font-semibold text-foreground">
                  All Captured ({cookieKeys.length})
                </span>
              ) : (
                <div className="inline-flex h-7.5 items-center rounded-full bg-[var(--sc-surface-soft)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCookieFilter('diffs')}
                    className={`h-6.5 rounded-full px-2.5 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      cookieFilter === 'diffs'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Diffs ({(item.cookieDiffs || []).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCookieFilter('all')}
                    className={`h-6.5 rounded-full px-2.5 font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      cookieFilter === 'all'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    All ({cookieKeys.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dimension Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
        {activeTab === 'headers' && (
          <div className="space-y-3.5">

            {assertions.length > 0 && (
              <div
                data-testid="inspector-assertions-panel"
                className="sc-surface-card rounded-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span>Catchpoint Assertions &amp; SLA Gates ({assertions.length})</span>
                  <span
                    className={`font-mono ${
                      failedAssertionCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {failedAssertionCount > 0
                      ? `${failedAssertionCount} FAILED`
                      : 'ALL PASSED'}
                  </span>
                </div>
                <div className="divide-y divide-[var(--sc-hairline)] font-mono text-xs">
                  {assertions.map((a, idx) => (
                    <div
                      key={`${a.rule}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{a.rule}</span>
                        <span className="text-muted-foreground">
                          expected {a.expected}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-foreground/90">{a.actual}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            a.passed
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                              : 'bg-rose-500/12 text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {a.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {((cand.requestHeadersSent &&
              Object.keys(cand.requestHeadersSent).length > 0) ||
              cand.requestBodySent) && (
              <div
                data-testid="inspector-request-payload"
                className="sc-surface-card rounded-2xl p-4 space-y-2 text-xs"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Outbound Request Config ({cand.httpMethod || 'GET'})
                </div>
                {cand.requestHeadersSent &&
                  Object.keys(cand.requestHeadersSent).length > 0 && (
                    <div className="font-mono text-xs space-y-1">
                      {Object.entries(cand.requestHeadersSent).map(([k, v]) => (
                        <div key={k} className="break-all">
                          <span className="text-muted-foreground">{k}:</span>{' '}
                          <span className="text-foreground">{v}</span>
                        </div>
                      ))}
                    </div>
                  )}
                {cand.requestBodySent && (
                  <pre className="overflow-x-auto rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-xs text-foreground">
                    {cand.requestBodySent}
                  </pre>
                )}
              </div>
            )}

            {compareMode === 'compare' &&
              item.functionalDiffs.some((d) => d.kind === 'status' || d.kind === 'assertions') && (
              <div className="rounded-2xl bg-rose-500/[0.08] px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-rose-700 dark:text-rose-400">
                    Critical Contract Drift Detected
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.functionalDiffs
                      .filter((d) => d.kind === 'status' || d.kind === 'assertions')
                      .map((d, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2 font-mono text-xs"
                        >
                          <span>
                            {d.kind}: {d.candidateValue} vs {d.baselineValue}
                          </span>
                          <button
                            type="button"
                            onClick={() => onToggleAcceptHeader(d.kind)}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-3 font-sans text-[11px] font-medium hover:bg-[var(--sc-surface-hover)] cursor-pointer shadow-xs"
                          >
                            {d.accepted ? (
                              <>
                                <Undo2 className="h-3 w-3" /> Undo
                              </>
                            ) : (
                              <>
                                <Check className="h-3 w-3" /> Accept
                              </>
                            )}
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            <div className="sc-surface-card overflow-x-auto rounded-2xl">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="w-[22%] px-3 py-2">Header</th>
                    <th className={compareMode === 'single' ? 'w-[66%] px-3 py-2' : 'w-[33%] px-3 py-2'}>
                      {compareMode === 'single'
                        ? `Captured Value (${candidateProfile?.label || candidateLabel})`
                        : `Env A (${candidateProfile?.label || candidateLabel})`}
                    </th>
                    {compareMode === 'compare' && (
                      <th className="w-[33%] px-3 py-2">
                        Env B ({baselineProfile?.label || baselineLabel})
                      </th>
                    )}
                    <th className="w-[12%] px-3 py-2 text-right">
                      {compareMode === 'single' ? 'Status' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)]">
                  {visibleHeaderKeys.map((key) => {
                    const valA = cand.capturedHeaders?.[key] ?? '—';
                    const valB = base?.capturedHeaders?.[key] ?? '—';
                    const matchedDiff = item.functionalDiffs.find(
                      (d) => d.field?.toLowerCase() === key.toLowerCase()
                    );
                    const isRuleAccepted =
                      Boolean(matchedDiff?.accepted) ||
                      acceptedRulesKinds.some(
                        (k) => k.toLowerCase() === key.toLowerCase()
                      );
                    const isDiff = compareMode === 'compare' && Boolean(matchedDiff);

                    return (
                      <tr
                        key={key}
                        className={
                          isDiff && !isRuleAccepted
                            ? 'bg-rose-500/[0.06]'
                            : isDiff && isRuleAccepted
                            ? 'bg-[var(--sc-surface-soft)]/70'
                            : 'hover:bg-[var(--sc-surface-soft)]/60 transition-colors'
                        }
                      >
                        <td className="px-3.5 py-2.5 font-mono font-medium text-foreground align-top break-words [overflow-wrap:anywhere]">
                          <div>{key}</div>
                          {isDiff && isRuleAccepted && (
                            <div className="mt-0.5 font-sans text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                              Accepted by policy
                            </div>
                          )}
                        </td>
                        <td className="group px-3.5 py-2.5 font-mono text-foreground/90 break-words [overflow-wrap:anywhere] align-top">
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="min-w-0 flex-1">{valA}</span>
                            {valA !== '—' && (
                              <button
                                type="button"
                                onClick={() => copyWithFeedback(`hA-${key}`, valA)}
                                aria-label={`Copy staging ${key}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer transition-opacity"
                              >
                                {copiedCellKey === `hA-${key}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        {compareMode === 'compare' && (
                          <td className="group px-3.5 py-2.5 font-mono text-muted-foreground break-words [overflow-wrap:anywhere] align-top">
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="min-w-0 flex-1">{valB}</span>
                              {valB !== '—' && (
                                <button
                                  type="button"
                                  onClick={() => copyWithFeedback(`hB-${key}`, valB)}
                                  aria-label={`Copy prod ${key}`}
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer transition-opacity"
                                >
                                  {copiedCellKey === `hB-${key}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 text-right align-top whitespace-nowrap">
                          {compareMode === 'single' ? (
                            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                              Captured
                            </span>
                          ) : isDiff ? (
                            <button
                              type="button"
                              onClick={() => onToggleAcceptHeader(key)}
                              data-testid={`accept-header-${key}`}
                              className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-medium cursor-pointer transition-colors ${
                                isRuleAccepted
                                  ? 'bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                  : 'bg-primary/12 text-primary hover:bg-primary/20'
                              }`}
                            >
                              {isRuleAccepted ? (
                                <>
                                  <Undo2 className="h-3 w-3" /> Undo
                                </>
                              ) : (
                                <>
                                  <Check className="h-3 w-3" /> Accept
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-muted-foreground">
                              Match
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleHeaderKeys.length === 0 && (
                    <tr>
                      <td
                        colSpan={compareMode === 'compare' ? 4 : 3}
                        className="px-4 py-8 text-center text-xs text-muted-foreground"
                      >
                        No headers match the active filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'cookies' && (
          <div className="space-y-3">

            <div className="sc-surface-card overflow-x-auto rounded-2xl">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="w-[22%] px-3.5 py-2.5">Cookie Name</th>
                    <th className={compareMode === 'single' ? 'w-[66%] px-3.5 py-2.5' : 'w-[33%] px-3.5 py-2.5'}>
                      {compareMode === 'single'
                        ? `Captured Cookie Value (${candidateProfile?.label || candidateLabel})`
                        : `Env A (${candidateProfile?.label || candidateLabel})`}
                    </th>
                    {compareMode === 'compare' && (
                      <th className="w-[33%] px-3.5 py-2.5">
                        Env B ({baselineProfile?.label || baselineLabel})
                      </th>
                    )}
                    <th className="w-[12%] px-3.5 py-2.5 text-right">
                      {compareMode === 'single' ? 'Status' : 'Action'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)]">
                  {visibleCookieKeys.map((cookieKey) => {
                    const valA = cand.capturedCookies?.[cookieKey] ?? '(not set)';
                    const valB = base?.capturedCookies?.[cookieKey] ?? '(not set)';
                    const matchedDiff = (item.cookieDiffs || []).find(
                      (d) => d.field?.toLowerCase() === cookieKey.toLowerCase()
                    );
                    const isAccepted =
                      Boolean(matchedDiff?.accepted) ||
                      acceptedCookies.includes(cookieKey.toLowerCase());
                    const isDiff = compareMode === 'compare' && Boolean(matchedDiff);

                    return (
                      <tr
                        key={cookieKey}
                        className={
                          isDiff && !isAccepted
                            ? 'bg-amber-500/[0.06]'
                            : isDiff && isAccepted
                            ? 'bg-[var(--sc-surface-soft)]/70'
                            : 'hover:bg-[var(--sc-surface-soft)]/60 transition-colors'
                        }
                      >
                        <td className="px-3.5 py-2.5 font-mono font-medium text-foreground align-top break-words [overflow-wrap:anywhere]">
                          <div>{cookieKey}</div>
                          {isDiff && isAccepted && (
                            <div className="mt-0.5 font-sans text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                              Allowlisted by policy
                            </div>
                          )}
                        </td>
                        <td className="group px-3.5 py-2.5 font-mono text-foreground/90 break-words [overflow-wrap:anywhere] align-top">
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="min-w-0 flex-1">{valA}</span>
                            {valA !== '(not set)' && (
                              <button
                                type="button"
                                onClick={() => copyWithFeedback(`cA-${cookieKey}`, valA)}
                                aria-label={`Copy staging cookie ${cookieKey}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer transition-opacity"
                              >
                                {copiedCellKey === `cA-${cookieKey}` ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        {compareMode === 'compare' && (
                          <td className="group px-3.5 py-2.5 font-mono text-muted-foreground break-words [overflow-wrap:anywhere] align-top">
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="min-w-0 flex-1">{valB}</span>
                              {valB !== '(not set)' && (
                                <button
                                  type="button"
                                  onClick={() => copyWithFeedback(`cB-${cookieKey}`, valB)}
                                  aria-label={`Copy prod cookie ${cookieKey}`}
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer transition-opacity"
                                >
                                  {copiedCellKey === `cB-${cookieKey}` ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 text-right align-top whitespace-nowrap">
                          {compareMode === 'single' ? (
                            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                              Captured
                            </span>
                          ) : isDiff ? (
                            <button
                              type="button"
                              onClick={() => onToggleAcceptCookie(cookieKey)}
                              data-testid={`accept-cookie-${cookieKey}`}
                              className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-medium cursor-pointer transition-colors ${
                                isAccepted
                                  ? 'bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                              }`}
                            >
                              {isAccepted ? (
                                <>
                                  <Undo2 className="h-3 w-3" /> Undo
                                </>
                              ) : (
                                <>
                                  <Check className="h-3 w-3" /> Accept
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-muted-foreground">
                              Match
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleCookieKeys.length === 0 && (
                    <tr>
                      <td
                        colSpan={compareMode === 'compare' ? 4 : 3}
                        className="px-4 py-8 text-center text-muted-foreground"
                      >
                        {cookieKeys.length === 0
                          ? 'No Set-Cookie headers recorded on this endpoint.'
                          : 'No cookies match the active filter.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'image' && compareMode === 'single' && (
          <div data-testid="single-run-visual-view" className="space-y-3.5">
            <div className="sc-surface-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-primary/12 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-primary">
                  Single Run DOM Capture
                </span>
                <span className="font-semibold text-foreground">
                  {candidateProfile
                    ? `${candidateProfile.label || candidateProfile.provider}`
                    : candidateLabel}
                </span>
                <span className="text-[var(--sc-hairline-strong)]">·</span>
                <span className="font-mono text-muted-foreground">
                  1280×760 Viewport · HTTP {cand.actualStatus} · {candMs}ms
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onRerunCheck(item.testId)}
                  disabled={isRerunningThis}
                  className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3 text-xs font-medium text-foreground cursor-pointer transition-colors"
                >
                  <RotateCw className={`h-3 w-3 text-primary ${isRerunningThis ? 'animate-spin' : ''}`} />
                  <span>Re-capture Screenshot</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] text-foreground cursor-pointer transition-colors"
                  aria-label="Expand screenshot"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="sc-surface-card rounded-2xl px-3.5 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  HTTP Status
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  HTTP {cand.actualStatus} (Expected {testDef?.expectedStatus || cand.expectedStatus || 200})
                </div>
              </div>
              <div className="sc-surface-card rounded-2xl px-3.5 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Edge Response Time
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
                  {candMs}ms ({cand.redirectChain?.length || 1} hop)
                </div>
              </div>
              <div className="sc-surface-card rounded-2xl px-3.5 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Headers &amp; Cookies
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
                  {headerKeys.length} headers · {cookieKeys.length} cookies
                </div>
              </div>
              <div className="sc-surface-card rounded-2xl px-3.5 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  SLA Assertions
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {assertions.length - failedAssertionCount}/{assertions.length} Passed
                </div>
              </div>
            </div>

            <div className="sc-surface-card rounded-2xl p-3">
              {isSideAUnavailable ? (
                <div
                  data-testid="screenshot-retry-card-A"
                  className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center"
                >
                  <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                  <div className="text-xs font-semibold text-foreground">
                    Live Screenshot Unavailable (HTTP {cand.actualStatus})
                  </div>
                  <div className="mt-3">
                    <button
                      type="button"
                      data-testid="btn-retry-screenshot-A"
                      disabled={isRerunningThis}
                      onClick={() => {
                        setFallbackStageA(0);
                        setRetryNonceA(Date.now());
                        onRerunCheck(item.testId);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                    >
                      <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                      {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative aspect-[16/9.5] w-full overflow-hidden rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]">
                  <img
                    src={sideAConsentImg}
                    alt={`${item.testName} Single Run DOM Capture`}
                    data-testid="dom-snapshot-img-A"
                    crossOrigin={sideAConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                    decoding="sync"
                    fetchPriority="high"
                    onError={handleImgErrorA}
                    className="h-full w-full object-cover object-top"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'image' && compareMode === 'compare' && (
          <div className="space-y-3.5">
            {/* Compact Single-Line Visual Toolbar + Persistent 1-Click Diff Region Accept Chips */}
            <div className="sc-surface-card rounded-2xl px-4 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                  <div className="inline-flex h-7.5 items-center rounded-full bg-[var(--sc-surface-soft)] p-0.5 text-[11px] shrink-0">
                    {(
                      [
                        { id: 'side', label: 'Side-by-Side' },
                        { id: 'wipe', label: 'Wipe Slider' },
                        { id: 'heatmap', label: 'Diff Box' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setVisualMode(mode.id)}
                        data-testid={`visual-mode-${mode.id}`}
                        className={`h-6.5 rounded-full px-2.5 font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          visualMode === mode.id
                            ? 'bg-primary text-primary-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <span
                    data-testid="visual-overall-drift-pct"
                    className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                      effectivePixelDiff > 5
                        ? 'text-rose-600 dark:text-rose-400'
                        : effectivePixelDiff > 0.1
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {effectivePixelDiff.toFixed(1)}% drift
                  </span>

                  <span className="text-[11px] text-muted-foreground truncate hidden xl:inline">
                    · Click any region chip or box to accept directly
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRunAiJudge(item.testId)}
                    disabled={isAiRunning}
                    data-testid="btn-run-ai-judge"
                    className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3 text-xs font-medium text-foreground disabled:opacity-60 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Sparkles
                      className={`h-3 w-3 text-primary ${
                        isAiRunning ? 'animate-pulse' : ''
                      }`}
                    />
                    <span>{isAiRunning ? 'Analyzing…' : 'AI Judge'}</span>
                  </button>

                  {(hasVisualDiff || visualVerdict !== 'same' || isVisualAccepted) && (
                    <button
                      type="button"
                      onClick={() => onToggleAcceptVisual(item.testId, driftingVisualParamIds)}
                      data-testid="btn-accept-visual"
                      className={`inline-flex h-7.5 items-center gap-1 rounded-full px-3 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        isVisualAccepted
                          ? 'bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                          : 'bg-primary/12 text-primary hover:bg-primary/20'
                      }`}
                    >
                      {isVisualAccepted ? (
                        <>
                          <Undo2 className="h-3 w-3" /> Undo All
                        </>
                      ) : (
                        <>
                          <Check className="h-3 w-3" /> Accept All
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] text-foreground cursor-pointer transition-colors"
                    aria-label="Expand screenshots"
                  >
                    <Maximize2 className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
              </div>

              {/* Persistent Static 1-Click Diff Region Bar (never disappears on hover) */}
              {itemizedFindings.some((f) => f.severity !== 'match') && (
                <div
                  data-testid="visual-static-diff-regions-bar"
                  className="flex flex-wrap items-center gap-1.5 border-t border-[var(--sc-hairline)] pt-2"
                >
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground shrink-0 mr-1">
                    Diff Regions:
                  </span>
                  {itemizedFindings.map((finding, idx) => {
                    if (finding.severity === 'match') return null;
                    const isParamAccepted = acceptedParamSet.has(finding.id);
                    const isPinned = pinnedZoneIndex === idx;
                    const isActive = isPinned || highlightedZoneIndex === idx;
                    return (
                      <div
                        key={`static-chip-${finding.id || idx}`}
                        data-testid={`visual-region-chip-${idx + 1}`}
                        onMouseEnter={() => setHighlightedZoneIndex(idx)}
                        onMouseLeave={() => setHighlightedZoneIndex(null)}
                        className={`inline-flex h-6.5 items-center overflow-hidden rounded-full text-[11px] transition-colors ${
                          isActive
                            ? 'bg-primary/15 ring-1 ring-primary/50'
                            : isParamAccepted
                            ? 'bg-emerald-500/12'
                            : finding.severity === 'major'
                            ? 'bg-rose-500/12'
                            : 'bg-amber-500/12'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setPinnedZoneIndex((prev) => (prev === idx ? null : idx))
                          }
                          title={`${finding.description} (Click to pin/unpin region #${idx + 1})`}
                          className="inline-flex h-full items-center gap-1 px-2 text-left cursor-pointer"
                        >
                          <span className="font-mono text-[10px] font-bold text-foreground">
                            #{idx + 1}
                          </span>
                          <span className="font-medium text-foreground truncate max-w-[140px]">
                            {finding.region}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                            {finding.zoneDeltaPct.toFixed(1)}%
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onToggleAcceptVisualParam) {
                              onToggleAcceptVisualParam(
                                item.testId,
                                finding.id,
                                driftingVisualParamIds
                              );
                            } else {
                              onToggleAcceptVisual(item.testId, driftingVisualParamIds);
                            }
                          }}
                          data-testid={`toolbar-accept-visual-param-${finding.id}`}
                          className={`inline-flex h-full items-center gap-0.5 border-l border-[var(--sc-hairline)] px-2 font-mono text-[10px] font-semibold cursor-pointer transition-colors ${
                            isParamAccepted
                              ? 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                              : 'text-primary hover:bg-primary hover:text-primary-foreground'
                          }`}
                        >
                          {isParamAccepted ? (
                            <>
                              <Undo2 className="h-2.5 w-2.5" />
                              <span>Undo</span>
                            </>
                          ) : (
                            <>
                              <Check className="h-2.5 w-2.5" />
                              <span>Accept</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {vlmComparisonReport && (
              <div
                data-testid="vlm-diff-report-card"
                className="sc-surface-card rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-hairline)] pb-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    <span className="text-xs font-semibold text-foreground">
                      Multimodal VLM Screenshot Diff Report
                    </span>
                    <span
                      data-testid="vlm-provider-badge"
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                        vlmComparisonReport.source === 'gemini'
                          ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                          : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {vlmComparisonReport.badgeLabel}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      ({vlmComparisonReport.model})
                    </span>
                  </div>
                  <span
                    data-testid="vlm-severity-badge"
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      vlmComparisonReport.parsed.severity === 'MAJOR'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : vlmComparisonReport.parsed.severity === 'MINOR'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    SEVERITY: {vlmComparisonReport.parsed.severity}
                  </span>
                </div>
                <pre
                  data-testid="vlm-plain-text-report"
                  className="whitespace-pre-wrap break-words rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-[11px] leading-relaxed text-foreground"
                >
                  {vlmComparisonReport.report}
                </pre>
              </div>
            )}

            {(() => {
              const triggerAcceptFinding = (finding: ItemizedVisualFinding) => {
                if (onToggleAcceptVisualParam) {
                  onToggleAcceptVisualParam(
                    item.testId,
                    finding.id,
                    driftingVisualParamIds
                  );
                } else {
                  onToggleAcceptVisual(item.testId, driftingVisualParamIds);
                }
              };

              const renderInteractiveDiffBoxes = (side: 'staging' | 'prod' | 'overlay') => (
                <>
                  {itemizedFindings.map((finding, idx) => {
                    const isPinned = pinnedZoneIndex === idx;
                    const isHovered = highlightedZoneIndex === idx;
                    const isSelected = isPinned || isHovered;
                    const isDrifting = finding.severity !== 'match';
                    if (!isDrifting && !isSelected) return null;
                    const b = finding.box;
                    if (!b) return null;
                    const isParamAccepted = isDrifting && acceptedParamSet.has(finding.id);
                    const boxColor = isParamAccepted
                      ? 'border-emerald-500/80 bg-emerald-500/10 hover:bg-emerald-500/20'
                      : finding.severity === 'major'
                      ? 'border-rose-500 bg-rose-500/10 hover:bg-rose-500/20'
                      : finding.severity === 'minor'
                      ? 'border-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
                      : 'border-emerald-500/70 bg-emerald-500/10';
                    const badgeLabel = isParamAccepted
                      ? 'ACCEPTED'
                      : finding.severity === 'major'
                      ? 'DIFFERENT'
                      : finding.severity === 'minor'
                      ? 'MINOR'
                      : 'MATCH';
                    const openUpward = b.y > 52;

                    return (
                      <div
                        key={`${side}-${finding.id || idx}`}
                        data-testid={
                          side === 'overlay'
                            ? `heatmap-zone-box-${idx + 1}`
                            : `diff-zone-box-${side}-${idx + 1}`
                        }
                        onMouseEnter={() => setHighlightedZoneIndex(idx)}
                        onMouseLeave={() =>
                          setHighlightedZoneIndex((prev) => (prev === idx ? null : prev))
                        }
                        onClick={() =>
                          setPinnedZoneIndex((prev) => (prev === idx ? null : idx))
                        }
                        className={`group/box absolute border-2 rounded-sm transition-all cursor-pointer ${boxColor} ${
                          isSelected ? 'ring-2 ring-primary z-50' : 'z-10 hover:z-50'
                        }`}
                        style={{
                          left: `${b.x}%`,
                          top: `${b.y}%`,
                          width: `${b.w}%`,
                          height: `${b.h}%`,
                        }}
                      >
                        {/* Top-Left Corner Pill with Direct 1-Click Accept/Undo Button */}
                        <div className="inline-flex items-center gap-1 bg-[var(--sc-surface)]/95 backdrop-blur-xs px-1.5 py-0.5 rounded-br-md font-mono text-[9px] font-bold text-foreground shadow-xs opacity-95 group-hover/box:opacity-100">
                          <span>#{idx + 1}</span>
                          <span className="hidden group-hover/box:inline font-sans font-semibold truncate max-w-[125px]">
                            {finding.region}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {finding.zoneDeltaPct.toFixed(1)}%
                          </span>
                          {compareMode === 'compare' && isDrifting && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerAcceptFinding(finding);
                              }}
                              data-testid={`box-pill-accept-${side}-${finding.id}`}
                              title={
                                isParamAccepted
                                  ? `Undo accept for #${idx + 1} ${finding.region}`
                                  : `Accept #${idx + 1} ${finding.region}`
                              }
                              className={`ml-0.5 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 font-mono text-[9px] font-bold cursor-pointer ${
                                isParamAccepted
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/30'
                                  : 'bg-primary text-primary-foreground hover:opacity-90'
                              }`}
                            >
                              {isParamAccepted ? (
                                <>
                                  <Undo2 className="h-2 w-2" />
                                  <span>Undo</span>
                                </>
                              ) : (
                                <>
                                  <Check className="h-2 w-2" />
                                  <span>Accept</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {/* Zero-Gap Hover Bridge Wrapper */}
                        <div
                          className={`absolute left-0 ${
                            openUpward ? 'bottom-full pb-1.5' : 'top-full pt-1.5'
                          } w-72 sm:w-80 z-50 transition-opacity ${
                            isSelected
                              ? 'opacity-100 pointer-events-auto'
                              : 'opacity-0 pointer-events-none group-hover/box:opacity-100 group-hover/box:pointer-events-auto'
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div
                            data-testid={`diff-hover-caption-${side}-${idx + 1}`}
                            className="studio-glass rounded-2xl p-3 text-left text-xs text-popover-foreground"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-[var(--sc-hairline)] pb-1.5">
                              <div className="font-semibold text-foreground truncate">
                                #{idx + 1} {finding.region}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isPinned && (
                                  <span className="rounded-full bg-primary/15 px-1.5 py-0.2 font-mono text-[9px] font-bold text-primary">
                                    PINNED
                                  </span>
                                )}
                                <span
                                  className={`font-mono text-[10px] font-bold ${
                                    isParamAccepted
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : finding.severity === 'major'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {badgeLabel} · {finding.zoneDeltaPct.toFixed(1)}%
                                </span>
                                {isPinned && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPinnedZoneIndex(null);
                                      setHighlightedZoneIndex(null);
                                    }}
                                    aria-label="Unpin diff popup"
                                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="mt-1.5 text-[11px] font-medium text-foreground leading-snug">
                              {finding.description}
                            </p>
                            {(finding.stagingObservation || finding.prodObservation) && (
                              <div className="mt-1.5 space-y-0.5 border-t border-[var(--sc-hairline)] pt-1.5 font-mono text-[10px] text-muted-foreground">
                                {finding.stagingObservation && (
                                  <div className="truncate" title={finding.stagingObservation}>
                                    <span className="font-semibold text-foreground">Env A:</span>{' '}
                                    {finding.stagingObservation}
                                  </div>
                                )}
                                {compareMode === 'compare' && finding.prodObservation && (
                                  <div className="truncate" title={finding.prodObservation}>
                                    <span className="font-semibold text-foreground">Env B:</span>{' '}
                                    {finding.prodObservation}
                                  </div>
                                )}
                              </div>
                            )}
                            {compareMode === 'compare' && isDrifting && (
                              <div className="mt-2 flex items-center justify-between border-t border-[var(--sc-hairline)] pt-2">
                                <span className="text-[10px] text-muted-foreground truncate pr-2">
                                  {finding.impact || 'Visual region delta'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    triggerAcceptFinding(finding);
                                  }}
                                  data-testid={
                                    side !== 'prod'
                                      ? `accept-visual-param-${finding.id}`
                                      : undefined
                                  }
                                  className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10px] font-semibold shrink-0 cursor-pointer transition-colors ${
                                    isParamAccepted
                                      ? 'bg-[var(--sc-surface-soft)] text-muted-foreground hover:text-foreground'
                                      : 'bg-primary/15 text-primary hover:bg-primary/25'
                                  }`}
                                >
                                  {isParamAccepted ? (
                                    <>
                                      <Undo2 className="h-2.5 w-2.5" /> Undo
                                    </>
                                  ) : (
                                    <>
                                      <Check className="h-2.5 w-2.5" /> Accept
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              );

              return (
                <>
                  {visualMode === 'wipe' && (
                    <div className="sc-surface-card rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                        <span>Env A ({candidateProfile?.label || candidateLabel})</span>
                        <span>Split: {wipePercent}%</span>
                        <span>Env B ({baselineProfile?.label || baselineLabel})</span>
                      </div>

                      {isSideAUnavailable || isSideBUnavailable ? (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {isSideAUnavailable ? (
                            <div
                              data-testid="screenshot-retry-card-A"
                              className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center"
                            >
                              <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                              <div className="text-xs font-semibold text-foreground">
                                Staging Live Screenshot Unavailable (HTTP {cand.actualStatus})
                              </div>
                              <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                                {cand.actualStatus >= 400
                                  ? `Endpoint returned HTTP ${cand.actualStatus}. Dummy or synthetic mock fallback images are disabled.`
                                  : 'Live Chromium screenshot was not captured or failed to load from the artifact store.'}
                              </p>
                              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  data-testid="btn-retry-screenshot-A"
                                  disabled={isRerunningThis}
                                  onClick={() => {
                                    setFallbackStageA(0);
                                    setRetryNonceA(Date.now());
                                    onRerunCheck(item.testId);
                                  }}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                                >
                                  <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                                  {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                                </button>
                                <button
                                  type="button"
                                  data-testid="btn-reload-image-A"
                                  onClick={() => {
                                    setFallbackStageA(0);
                                    setRetryNonceA(Date.now());
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer shadow-xs"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Reload Image
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="relative aspect-[16/9.5] w-full overflow-hidden rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]">
                              <img
                                src={sideAConsentImg}
                                alt={`${item.testName} Staging candidate`}
                                data-testid="dom-snapshot-img-A"
                                crossOrigin={sideAConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                                decoding="sync"
                                fetchPriority="high"
                                onError={handleImgErrorA}
                                className="h-full w-full object-cover object-top"
                              />
                              {renderInteractiveDiffBoxes('staging')}
                            </div>
                          )}

                          {isSideBUnavailable ? (
                            <div
                              data-testid="screenshot-retry-card-B"
                              className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center"
                            >
                              <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                              <div className="text-xs font-semibold text-foreground">
                                Production Live Screenshot Unavailable (HTTP {sideBStatus})
                              </div>
                              <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                                {sideBStatus >= 400
                                  ? `Endpoint returned HTTP ${sideBStatus}. Click Retry Live Capture to re-probe.`
                                  : 'Live Chromium screenshot was not captured or failed to load from the artifact store.'}
                              </p>
                              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  data-testid="btn-retry-screenshot-B"
                                  disabled={isRerunningThis}
                                  onClick={() => {
                                    setFallbackStageB(0);
                                    setRetryNonceB(Date.now());
                                    onRerunCheck(item.testId);
                                  }}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                                >
                                  <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                                  {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                                </button>
                                <button
                                  type="button"
                                  data-testid="btn-reload-image-B"
                                  onClick={() => {
                                    setFallbackStageB(0);
                                    setRetryNonceB(Date.now());
                                  }}
                                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer shadow-xs"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Reload Image
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="relative aspect-[16/9.5] w-full overflow-hidden rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]">
                              <img
                                src={sideBConsentImg}
                                alt={`${item.testName} Production baseline`}
                                data-testid="dom-snapshot-img-B"
                                crossOrigin={sideBConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                                decoding="sync"
                                fetchPriority="high"
                                onError={handleImgErrorB}
                                className="h-full w-full object-cover object-top"
                              />
                              {renderInteractiveDiffBoxes('prod')}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="relative aspect-[16/9.5] w-full rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]">
                            <div className="relative h-full w-full overflow-hidden rounded-xl">
                              <img
                                src={sideBConsentImg}
                                alt={`${item.testName} Production baseline`}
                                data-testid="dom-snapshot-img-B"
                                crossOrigin={sideBConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                                decoding="sync"
                                fetchPriority="high"
                                onError={handleImgErrorB}
                                className="h-full w-full object-cover object-top"
                              />
                              <div
                                className="absolute inset-0 overflow-hidden"
                                style={{ clipPath: `inset(0 ${100 - wipePercent}% 0 0)` }}
                              >
                                <img
                                  src={sideAConsentImg}
                                  alt={`${item.testName} Staging candidate`}
                                  data-testid="dom-snapshot-img-A"
                                  crossOrigin={sideAConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                                  decoding="sync"
                                  fetchPriority="high"
                                  onError={handleImgErrorA}
                                  className="h-full w-full object-cover object-top"
                                />
                              </div>
                              <div
                                className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary shadow"
                                style={{ left: `${wipePercent}%` }}
                              />
                            </div>
                            {renderInteractiveDiffBoxes('overlay')}
                          </div>

                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={wipePercent}
                            onChange={(e) => setWipePercent(Number(e.target.value))}
                            aria-label="Visual comparison wipe slider"
                            className="w-full accent-primary cursor-ew-resize"
                          />
                        </>
                      )}
                    </div>
                  )}

                  {visualMode === 'side' && (
                    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                      <div className="sc-surface-card rounded-2xl p-3">
                        <div className="mb-2 flex items-center justify-between text-xs font-mono text-muted-foreground">
                          <span className="truncate font-semibold text-foreground/85">
                            {candidateProfile
                              ? `Env A · ${candidateProfile.label || candidateProfile.provider}`
                              : `Env A (${candidateLabel})`}
                          </span>
                          <span className="shrink-0">HTTP {cand.actualStatus}</span>
                        </div>
                        {isSideAUnavailable ? (
                          <div
                            data-testid="screenshot-retry-card-A"
                            className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-5 text-center"
                          >
                            <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                            <div className="text-xs font-semibold text-foreground">
                              Staging Live Screenshot Unavailable (HTTP {cand.actualStatus})
                            </div>
                            <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                              {cand.actualStatus >= 400
                                ? `Endpoint returned HTTP ${cand.actualStatus}. Dummy or synthetic mock fallback images are disabled.`
                                : 'Live Chromium screenshot was not captured or failed to load from the artifact store.'}
                            </p>
                            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                data-testid="btn-retry-screenshot-A"
                                disabled={isRerunningThis}
                                onClick={() => {
                                  setFallbackStageA(0);
                                  setRetryNonceA(Date.now());
                                  onRerunCheck(item.testId);
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                              >
                                <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                                {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                              </button>
                              <button
                                type="button"
                                data-testid="btn-reload-image-A"
                                onClick={() => {
                                  setFallbackStageA(0);
                                  setRetryNonceA(Date.now());
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer shadow-xs"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Reload Image
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="relative aspect-[16/9.5] w-full rounded-xl border border-[var(--sc-hairline)]">
                            <img
                              src={sideAConsentImg}
                              alt={`${item.testName} Staging`}
                              data-testid="dom-snapshot-img-A"
                              crossOrigin={sideAConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                              decoding="sync"
                              fetchPriority="high"
                              onError={handleImgErrorA}
                              className="h-full w-full rounded-xl object-cover object-top"
                            />
                            {renderInteractiveDiffBoxes('staging')}
                          </div>
                        )}
                      </div>

                      <div className="sc-surface-card rounded-2xl p-3">
                        <div className="mb-2 flex items-center justify-between text-xs font-mono text-muted-foreground">
                          <span className="truncate font-semibold text-foreground/85">
                            {baselineProfile
                              ? `Env B · ${baselineProfile.label || baselineProfile.provider}`
                              : `Env B (${baselineLabel})`}
                          </span>
                          <span className="shrink-0">HTTP {sideBStatus}</span>
                        </div>
                        {isSideBUnavailable ? (
                          <div
                            data-testid="screenshot-retry-card-B"
                            className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-5 text-center"
                          >
                            <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                            <div className="text-xs font-semibold text-foreground">
                              Production Live Screenshot Unavailable (HTTP {sideBStatus})
                            </div>
                            <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                              {sideBStatus >= 400
                                ? `Endpoint returned HTTP ${sideBStatus}. Click Retry Live Capture to re-probe.`
                                : 'Live Chromium screenshot was not captured or failed to load from the artifact store.'}
                            </p>
                            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                data-testid="btn-retry-screenshot-B"
                                disabled={isRerunningThis}
                                onClick={() => {
                                  setFallbackStageB(0);
                                  setRetryNonceB(Date.now());
                                  onRerunCheck(item.testId);
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                              >
                                <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                                {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                              </button>
                              <button
                                type="button"
                                data-testid="btn-reload-image-B"
                                onClick={() => {
                                  setFallbackStageB(0);
                                  setRetryNonceB(Date.now());
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer shadow-xs"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Reload Image
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="relative aspect-[16/9.5] w-full rounded-xl border border-[var(--sc-hairline)]">
                            <img
                              src={sideBConsentImg}
                              alt={`${item.testName} Production`}
                              data-testid="dom-snapshot-img-B"
                              crossOrigin={sideBConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                              decoding="sync"
                              fetchPriority="high"
                              onError={handleImgErrorB}
                              className="h-full w-full rounded-xl object-cover object-top"
                            />
                            {renderInteractiveDiffBoxes('prod')}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {visualMode === 'heatmap' && (
                    <div className="sc-surface-card rounded-2xl p-3.5">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                        <div className="flex items-center gap-2.5">
                          <span>RGBA Pixel Diff &amp; Multi-Zone Hover Captions</span>
                          <div className="inline-flex rounded-full bg-[var(--sc-surface-soft)] p-0.5 text-[11px]">
                            <button
                              type="button"
                              data-testid="heatmap-submode-pixel"
                              onClick={() => setHeatmapOverlayMode('pixel-heatmap')}
                              className={`rounded-full px-2.5 py-0.5 font-sans font-medium cursor-pointer transition-colors ${
                                heatmapOverlayMode === 'pixel-heatmap'
                                  ? 'bg-primary text-primary-foreground shadow-xs'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              Pixel Heatmap
                            </button>
                            <button
                              type="button"
                              data-testid="heatmap-submode-zones"
                              onClick={() => setHeatmapOverlayMode('zone-boxes')}
                              className={`rounded-full px-2.5 py-0.5 font-sans font-medium cursor-pointer transition-colors ${
                                heatmapOverlayMode === 'zone-boxes'
                                  ? 'bg-primary text-primary-foreground shadow-xs'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              Staging + Zone Boxes
                            </button>
                          </div>
                        </div>
                        <span>
                          {diffBox
                            ? `Bounding Box (${diffBox.x}%, ${diffBox.y}%) · ${diffBox.w}% × ${diffBox.h}% · ${effectivePixelDiff.toFixed(2)}% pixel delta`
                            : '0.00% pixel delta — Visually identical'}
                        </span>
                      </div>
                      {isSideAUnavailable ? (
                        <div
                          data-testid="screenshot-retry-card-A"
                          className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center"
                        >
                          <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                          <div className="text-xs font-semibold text-foreground">
                            Staging Live Screenshot Unavailable (HTTP {cand.actualStatus})
                          </div>
                          <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
                            Live Chromium screenshot was not captured or failed to load. Click Retry Live Capture to re-probe.
                          </p>
                          <div className="mt-3 flex items-center gap-2">
                            <button
                              type="button"
                              data-testid="btn-retry-screenshot-A"
                              disabled={isRerunningThis}
                              onClick={() => {
                                setFallbackStageA(0);
                                setRetryNonceA(Date.now());
                                onRerunCheck(item.testId);
                              }}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 disabled:opacity-60 cursor-pointer"
                            >
                              <RotateCw className={`h-3.5 w-3.5 ${isRerunningThis ? 'animate-spin' : ''}`} />
                              {isRerunningThis ? 'Capturing Live DOM…' : 'Retry Live Capture'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="relative aspect-[16/9.5] w-full rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]">
                          <img
                            src={
                              heatmapOverlayMode === 'pixel-heatmap' && heatmapDataUrl
                                ? heatmapDataUrl
                                : sideAConsentImg
                            }
                            alt={`${item.testName} diff overlay`}
                            data-testid="dom-snapshot-heatmap-img"
                            crossOrigin={
                              (heatmapOverlayMode === 'pixel-heatmap' && heatmapDataUrl) ||
                              sideAConsentImg.startsWith('data:')
                                ? undefined
                                : 'anonymous'
                            }
                            decoding="sync"
                            onError={handleImgErrorA}
                            className="h-full w-full rounded-xl object-cover object-top"
                          />
                          {diffBox && effectivePixelDiff > 0.1 && (
                            <div
                              data-testid="overall-diff-bounding-box"
                              className="pointer-events-none absolute border-2 border-dashed border-rose-500/80 bg-rose-500/5"
                              style={{
                                left: `${diffBox.x}%`,
                                top: `${diffBox.y}%`,
                                width: `${diffBox.w}%`,
                                height: `${diffBox.h}%`,
                              }}
                            />
                          )}
                          {renderInteractiveDiffBoxes('overlay')}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {activeTab === 'flow' && (
          <div className="space-y-4">
            {stepResults.length > 0 && (
              <div
                data-testid="inspector-tx-steps"
                className="sc-surface-card rounded-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span>Multi-Step Transaction Waterfall ({stepResults.length} steps)</span>
                  <span className="font-mono text-foreground">
                    {typeMeta.defaultMonitor}
                  </span>
                </div>
                <div className="divide-y divide-[var(--sc-hairline)] font-mono text-xs">
                  {stepResults.map((s) => (
                    <div
                      key={s.step}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-primary">#{s.step}</span>
                          <span className="font-semibold text-foreground">{s.action}</span>
                          <span className="text-muted-foreground truncate">{s.target}</span>
                        </div>
                        {s.detail && (
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {s.detail}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="text-muted-foreground">{s.durationMs}ms</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            s.status === 'pass'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                              : 'bg-rose-500/12 text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {s.status.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(cand.scriptResult || testDef?.customScript?.trim()) && (
              <div
                data-testid="inspector-script-panel"
                className="sc-surface-card rounded-2xl p-4 text-xs space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Programmable Script Execution ({getScriptEngineMeta(cand.scriptResult?.engine || testDef?.scriptEngine || 'playwright').label})
                  </div>
                  {cand.scriptResult && (
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="text-muted-foreground">
                        {cand.scriptResult.executionMode === 'real-chromium-playwright'
                          ? 'Real Headless Chromium'
                          : 'Emulated Script Runner'}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums text-foreground">
                        {cand.scriptResult.durationMs}ms
                      </span>
                      <span>·</span>
                      <span
                        className={`font-semibold ${
                          cand.scriptResult.passed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {cand.scriptResult.passed ? 'PASSED' : 'FAILED'}
                      </span>
                    </div>
                  )}
                </div>

                {cand.scriptResult?.metrics && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono text-[11px]">
                    {cand.scriptResult.pageTitle && (
                      <div className="col-span-2">
                        <div className="text-muted-foreground">Page Title</div>
                        <div className="text-foreground truncate">
                          {cand.scriptResult.pageTitle}
                        </div>
                      </div>
                    )}
                    {cand.scriptResult.metrics.domContentLoadedMs !== undefined && (
                      <div>
                        <div className="text-muted-foreground">DOMContentLoaded</div>
                        <div className="text-foreground tabular-nums">
                          {cand.scriptResult.metrics.domContentLoadedMs}ms
                        </div>
                      </div>
                    )}
                    {cand.scriptResult.metrics.loadEventMs !== undefined && (
                      <div>
                        <div className="text-muted-foreground">Load Event</div>
                        <div className="text-foreground tabular-nums">
                          {cand.scriptResult.metrics.loadEventMs}ms
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {cand.scriptResult?.error && (
                  <div className="rounded-xl bg-rose-500/10 p-3 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                    {cand.scriptResult.error}
                  </div>
                )}

                {cand.scriptResult && cand.scriptResult.consoleLogs.length > 0 && (
                  <div
                    data-testid="inspector-script-console"
                    className="rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-[11px] text-foreground space-y-0.5 max-h-36 overflow-y-auto"
                  >
                    {cand.scriptResult.consoleLogs.map((line, i) => (
                      <div key={i} className="break-all">
                        {line}
                      </div>
                    ))}
                  </div>
                )}

                {testDef?.customScript?.trim() && (
                  <details data-testid="inspector-script-source" className="pt-1">
                    <summary className="cursor-pointer font-mono text-[11px] text-primary hover:underline">
                      View Executed Test Script Source ({testDef.customScript.trim().split('\n').length} lines)
                    </summary>
                    <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-[11px] text-foreground whitespace-pre">
                      {testDef.customScript}
                    </pre>
                  </details>
                )}
              </div>
            )}

            {cand.sslResult && (
              <div
                data-testid="inspector-ssl-panel"
                className="sc-surface-card rounded-2xl p-4 text-xs space-y-2.5"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  X.509 SSL / TLS Handshake Inspection
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono text-[11px]">
                  <div>
                    <div className="text-muted-foreground">Subject</div>
                    <div className="text-foreground break-all">{cand.sslResult.subject}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Issuer CA</div>
                    <div className="text-foreground break-all">{cand.sslResult.issuer}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Expiry &amp; SANs</div>
                    <div className="text-foreground tabular-nums">
                      {cand.sslResult.daysRemaining}d left · {cand.sslResult.sanCount} SANs
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">TLS Protocol</div>
                    <div className="text-foreground">{cand.sslResult.tlsProtocol}</div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-muted-foreground">Cipher Suite</div>
                    <div className="text-foreground break-all">{cand.sslResult.cipher}</div>
                  </div>
                </div>
              </div>
            )}

            {cand.dnsResult && (
              <div
                data-testid="inspector-dns-panel"
                className="sc-surface-card rounded-2xl p-4 text-xs space-y-2.5"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  DNS &amp; DNSSEC Query Telemetry
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono text-[11px]">
                  <div>
                    <div className="text-muted-foreground">Record</div>
                    <div className="text-foreground font-semibold">{cand.dnsResult.recordType}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Resolver</div>
                    <div className="text-foreground">{cand.dnsResult.server}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Query Time</div>
                    <div className="text-foreground tabular-nums">{cand.dnsResult.queryMs}ms</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">DNSSEC</div>
                    <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {cand.dnsResult.dnssecValid ? 'VALIDATED' : 'UNSIGNED'}
                    </div>
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--sc-surface-soft)] p-2.5 font-mono text-[11px] text-foreground break-all">
                  {cand.dnsResult.answers.join(' · ')}
                </div>
              </div>
            )}

            {cand.networkResult && (
              <div
                data-testid="inspector-network-panel"
                className="sc-surface-card rounded-2xl p-4 text-xs space-y-2.5"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Network Socket &amp; BGP Telemetry
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono text-[11px]">
                  <div>
                    <div className="text-muted-foreground">Protocol / Port</div>
                    <div className="text-foreground">
                      {cand.networkResult.protocol} :{cand.networkResult.port}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">TCP Handshake</div>
                    <div className="text-foreground tabular-nums">
                      {cand.networkResult.tcpHandshakeMs}ms
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">BGP Prefix</div>
                    <div className="text-foreground">{cand.networkResult.bgpPrefix || '—'}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Origin ASN</div>
                    <div className="text-foreground">{cand.networkResult.bgpOriginAsn || '—'}</div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {[
                {
                  label: `Staging (${candidateLabel})`,
                  result: cand,
                  fallbackEdge: 'staging-edge.net',
                },
                ...(compareMode === 'compare' && base
                  ? [
                      {
                        label: `Production (${baselineLabel})`,
                        result: base,
                        fallbackEdge: 'prod-edge.net',
                      },
                    ]
                  : []),
              ].map((side) => (
                <div
                  key={side.label}
                  className="sc-surface-card rounded-2xl p-4 text-xs"
                >
                  <div className="font-semibold text-foreground">{side.label}</div>
                  <div className="mt-1.5 font-mono text-[11px] text-muted-foreground space-y-0.5 tabular-nums">
                    <div>Edge: {side.result.edgeHostname || side.fallbackEdge}</div>
                    <div>Edge IP: {side.result.stagingEdgeIp || '—'}</div>
                    <div>
                      Total Duration:{' '}
                      <span className="font-semibold text-foreground">
                        {side.result.httpFlowSummary?.totalDurationMs ?? side.result.durationMs}ms
                      </span>
                    </div>
                  </div>
                  <div className="mt-3.5 divide-y divide-[var(--sc-hairline)]">
                    {(side.result.redirectChain || []).map((hop, idx) => {
                      const t = hop.timings;
                      const sumMs = t
                        ? Math.max(1, t.dnsMs + t.tcpMs + t.tlsMs + t.ttfbMs)
                        : 1;
                      return (
                        <div
                          key={hop.hopNumber ?? idx}
                          className="py-2.5 first:pt-0 last:pb-0 font-mono text-[11px] space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-foreground">
                              Hop {hop.hopNumber ?? idx + 1} · HTTP {hop.status}
                            </span>
                            <span className="tabular-nums font-semibold">{hop.durationMs}ms</span>
                          </div>
                          <div className="text-muted-foreground truncate">{hop.url}</div>
                          {t && (
                            <>
                              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--sc-surface-soft)]">
                                <div
                                  className="bg-sky-500"
                                  style={{ width: `${(t.dnsMs / sumMs) * 100}%` }}
                                  title={`DNS ${t.dnsMs}ms`}
                                />
                                <div
                                  className="bg-amber-500"
                                  style={{ width: `${(t.tcpMs / sumMs) * 100}%` }}
                                  title={`TCP ${t.tcpMs}ms`}
                                />
                                <div
                                  className="bg-indigo-500"
                                  style={{ width: `${(t.tlsMs / sumMs) * 100}%` }}
                                  title={`TLS ${t.tlsMs}ms`}
                                />
                                <div
                                  className="bg-emerald-500"
                                  style={{ width: `${(t.ttfbMs / sumMs) * 100}%` }}
                                  title={`TTFB ${t.ttfbMs}ms`}
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                                  DNS {t.dnsMs}ms
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                  TCP {t.tcpMs}ms
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                                  TLS {t.tlsMs}ms
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  TTFB {t.ttfbMs}ms
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="sc-surface-card rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    Zero-Secret Reproduction (curl --resolve)
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Pinned to the exact target edge IP — auth headers and cookies are redacted.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(curlSnippet);
                    setCopiedCurl(true);
                    setTimeout(() => setCopiedCurl(false), 1800);
                  }}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3.5 text-xs font-medium cursor-pointer transition-colors"
                >
                  <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                  {copiedCurl ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="mt-2.5 overflow-x-auto rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-[11px] text-foreground">
                {curlSnippet}
              </pre>
            </div>

            {cand.responseBodySnippet && (
              <details className="sc-surface-card rounded-2xl p-4 text-xs">
                <summary className="cursor-pointer font-semibold text-foreground">
                  Live Captured Response Body Snippet ({cand.responseBodySnippet.length} chars)
                </summary>
                <pre className="mt-2.5 max-h-64 overflow-auto rounded-xl bg-[var(--sc-surface-soft)] p-3 font-mono text-[11px] text-foreground whitespace-pre-wrap break-all">
                  {cand.responseBodySnippet.slice(0, 4000)}
                </pre>
              </details>
            )}
          </div>
        )}
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="studio-glass w-full max-w-6xl rounded-3xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3.5 flex items-center justify-between">
              <div className="font-display text-sm font-semibold text-foreground">
                {item.testId} · {item.testName}
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors"
                aria-label="Close lightbox"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-xs font-mono text-muted-foreground">
                  Staging ({candidateLabel})
                </div>
                {isSideAUnavailable ? (
                  <div className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center">
                    <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                    <div className="text-xs font-semibold text-foreground">
                      Staging Live Screenshot Unavailable
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFallbackStageA(0);
                        setRetryNonceA(Date.now());
                        onRerunCheck(item.testId);
                      }}
                      className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      Retry Live Capture
                    </button>
                  </div>
                ) : (
                  <img
                    src={sideAConsentImg}
                    alt="Staging full preview"
                    crossOrigin={sideAConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                    decoding="sync"
                    onError={handleImgErrorA}
                    className="w-full rounded-2xl border border-[var(--sc-hairline)]"
                  />
                )}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-mono text-muted-foreground">
                  Production ({baselineLabel})
                </div>
                {isSideBUnavailable ? (
                  <div className="flex aspect-[16/9.5] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] p-6 text-center">
                    <AlertTriangle className="mb-2 h-6 w-6 text-amber-600 dark:text-amber-400" />
                    <div className="text-xs font-semibold text-foreground">
                      Production Live Screenshot Unavailable
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFallbackStageB(0);
                        setRetryNonceB(Date.now());
                        onRerunCheck(item.testId);
                      }}
                      className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-95 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      Retry Live Capture
                    </button>
                  </div>
                ) : (
                  <img
                    src={sideBConsentImg}
                    alt="Production full preview"
                    crossOrigin={sideBConsentImg.startsWith('data:') ? undefined : 'anonymous'}
                    decoding="sync"
                    onError={handleImgErrorB}
                    className="w-full rounded-2xl border border-[var(--sc-hairline)]"
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
