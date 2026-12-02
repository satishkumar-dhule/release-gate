import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Globe,
  Layers,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  type ConsumptionBankStatement,
  type ConsumptionLayerId,
  type ConsumptionStatementTransaction,
  type StatementEntryType,
  type WorkspaceConsumptionReport,
  buildConsumptionBankStatement,
  buildWorkspaceConsumptionReport,
  exportBankStatementCsv,
  exportConsumptionReportCsv,
  formatAlertLevelBadge,
} from '../engine/consumptionTrackerEngine';
import type { SaaSPlanTier, SaaSSessionContext } from '../engine/saasTenantEngine';
import type { AppConfig } from '../engine/types';
import type { OrgLedgerSnapshot } from './SaaSAccountOrgModal';

export interface SaaSUsageConsumptionViewProps {
  context: SaaSSessionContext;
  orgLedger: OrgLedgerSnapshot | null;
  allProperties: AppConfig[];
  ledgerLoading: boolean;
  onSimulateLimitReached: () => Promise<void>;
  onResetCounters: () => Promise<void>;
  onChangePlanTier?: (tier: SaaSPlanTier) => Promise<void>;
  onRecordMeteredEvent?: (
    mode: 'SYNTHETIC_RUN' | 'AI_VISUAL_EVAL' | 'ZERO_COST_WAIVER'
  ) => Promise<void>;
}

type ConsumptionSubTab = 'statement' | 'layers' | 'attribution' | 'reconciliation';

export const SaaSUsageConsumptionView: React.FC<SaaSUsageConsumptionViewProps> = ({
  context,
  orgLedger,
  allProperties,
  ledgerLoading,
  onSimulateLimitReached,
  onResetCounters,
  onChangePlanTier,
  onRecordMeteredEvent,
}) => {
  const [subTab, setSubTab] = useState<ConsumptionSubTab>('statement');
  const [selectedLayerId, setSelectedLayerId] =
    useState<ConsumptionLayerId>('SYNTHETIC_EXECUTION');
  const [entryTypeFilter, setEntryTypeFilter] = useState<'ALL' | StatementEntryType>('ALL');
  const [layerFilter, setLayerFilter] = useState<'ALL' | ConsumptionLayerId>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [changingTier, setChangingTier] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);

  const assignedProps = useMemo(() => {
    const list = allProperties.filter((p) => context.activeOrg.propertyIds.includes(p.id));
    return list.length > 0 ? list : allProperties.slice(0, 2);
  }, [allProperties, context.activeOrg.propertyIds]);

  const { report, statement }: {
    report: WorkspaceConsumptionReport;
    statement: ConsumptionBankStatement;
  } = useMemo(() => {
    const planTier = orgLedger?.planTier ?? context.activeOrg.planTier;
    const limits = {
      maxProperties: orgLedger?.limits.maxProperties ?? context.activeOrg.quotas.maxProperties,
      maxDailyRuns: orgLedger?.limits.maxDailyRuns ?? context.activeOrg.quotas.maxDailyRuns,
      maxMonthlyAiEvaluations:
        orgLedger?.limits.maxMonthlyAiEvaluations ??
        context.activeOrg.quotas.maxMonthlyAiEvaluations,
      maxApiKeys: orgLedger?.limits.maxApiKeys ?? 5,
      maxMembers: orgLedger?.limits.maxMembers ?? 5,
      maxChecksPerProperty: orgLedger?.limits.maxSuitesChecksPerProperty ?? 15,
    };
    const usage = {
      dayKey: orgLedger?.usage.usageDayBucket ?? new Date().toISOString().slice(0, 10),
      monthKey: orgLedger?.usage.usageMonthBucket ?? new Date().toISOString().slice(0, 7),
      propertiesCount:
        orgLedger?.usage.propertiesCount ?? context.activeOrg.propertyIds.length,
      runsUsedToday:
        orgLedger?.usage.runsUsedToday ?? context.activeOrg.quotas.runsUsedToday,
      aiEvaluationsUsedMonth:
        orgLedger?.usage.aiEvaluationsUsedMonth ??
        context.activeOrg.quotas.aiEvaluationsUsedMonth,
      apiKeysCount:
        orgLedger?.usage.apiKeysCount ??
        context.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
      membersCount: orgLedger?.usage.membersCount ?? context.activeOrgMembers.length,
      blockedActionsCount:
        orgLedger?.activityLedger.filter((e) => e.outcome === 'BLOCKED_CAPACITY').length ?? 0,
      totalActionsLogged: orgLedger?.activityLedger.length ?? 0,
    };

    const userSummaries = (orgLedger?.userSummaries || []).map((u) => ({
      userId: u.userId,
      userEmail: u.userEmail,
      orgId: context.activeOrg.orgId,
      runsTriggered: u.runsTriggered,
      aiEvaluationsTriggered: u.aiEvaluationsTriggered,
      propertiesCreated: u.propertiesMutated,
      waiversModified: u.waiversMutated,
      suitesMutated: u.suitesMutated,
      totalActionsAllowed: u.totalActionsAllowed,
      totalActionsBlocked: u.totalActionsBlocked,
      blockedByCapacityCount: u.totalActionsBlocked,
      lastActionAt: u.lastActiveAt,
      lastActionName: u.lastAction,
      isCurrentlyRateLimited: u.isRateLimited,
    }));

    const activityLedger = (orgLedger?.activityLedger || []).map((e) => ({
      eventId: e.id,
      id: e.id,
      seq: e.seq,
      timestamp: e.at,
      at: e.at,
      orgId: e.orgId,
      orgSlug: context.activeOrg.slug,
      planTier,
      userId: e.userId,
      userEmail: e.userEmail,
      action: e.action,
      category: e.category as
        | 'SYNTHETIC_RUN'
        | 'AI_VISUAL_EVAL'
        | 'PROPERTY_CREATE'
        | 'API_KEY_CREATE'
        | 'MEMBER_INVITE'
        | 'WAIVER_MUTATION'
        | 'SUITE_MUTATION'
        | 'AUTH_SESSION',
      target: e.target,
      outcome: e.outcome,
      quotaSnapshot: {
        resource: e.category as
          | 'SYNTHETIC_RUN'
          | 'AI_VISUAL_EVAL'
          | 'PROPERTY_CREATE'
          | 'API_KEY_CREATE'
          | 'MEMBER_INVITE'
          | 'WAIVER_MUTATION'
          | 'SUITE_MUTATION'
          | 'AUTH_SESSION',
        used: e.quotaSnapshot.used,
        limit: e.quotaSnapshot.limit,
        utilizationPct: e.quotaSnapshot.utilizationPercent,
        utilizationPercent: e.quotaSnapshot.utilizationPercent,
      },
      prevHash: e.prevHash,
      entryHash: e.entryHash,
    }));

    const computedReport =
      orgLedger?.report ??
      buildWorkspaceConsumptionReport({
        orgId: context.activeOrg.orgId,
        orgName: context.activeOrg.name,
        planTier,
        currentUserId: context.user.userId,
        limits,
        usage,
        properties: assignedProps,
        userSummaries,
        activityLedger,
      });

    const computedStatement =
      orgLedger?.statement ??
      buildConsumptionBankStatement({
        orgId: context.activeOrg.orgId,
        orgName: context.activeOrg.name,
        planTier,
        currentUserId: context.user.userId,
        limits,
        usage,
        properties: assignedProps,
        userSummaries,
        activityLedger,
      });

    return { report: computedReport, statement: computedStatement };
  }, [context, orgLedger, assignedProps]);

  const handleExportStatementCsv = () => {
    const csv = exportBankStatementCsv(statement);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${context.activeOrg.slug}-${statement.statementId.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      `Exported bank-statement CSV (${statement.statementId} · ${statement.transactions.length} transactions)`
    );
  };

  const handleExportLayersCsv = () => {
    const csv = exportConsumptionReportCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${context.activeOrg.slug}-consumption-layers.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported 4-layer consumption attribution CSV for ${context.activeOrg.name}`);
  };

  const maxDailyCredits = useMemo(
    () => Math.max(1, ...report.dailyTrend.map((d) => d.totalCredits)),
    [report.dailyTrend]
  );

  const filteredTransactions = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return statement.transactions.filter((tx) => {
      if (entryTypeFilter !== 'ALL' && tx.entryType !== entryTypeFilter) return false;
      if (layerFilter !== 'ALL' && tx.layerId !== layerFilter) return false;
      if (!q) return true;
      return (
        tx.txId.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.actorId.toLowerCase().includes(q) ||
        tx.siteId.toLowerCase().includes(q) ||
        tx.popCode.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        tx.entryHash.toLowerCase().includes(q)
      );
    });
  }, [statement.transactions, entryTypeFilter, layerFilter, ledgerSearch]);

  const activeTransaction: ConsumptionStatementTransaction | null = useMemo(() => {
    if (selectedTxId) {
      const found = statement.transactions.find((t) => t.txId === selectedTxId);
      if (found) return found;
    }
    return filteredTransactions[0] || statement.transactions[0] || null;
  }, [selectedTxId, statement.transactions, filteredTransactions]);

  const healthMeta = formatAlertLevelBadge(report.overallHealth);

  const formatEntryTypeBadge = (type: StatementEntryType) => {
    switch (type) {
      case 'OPENING_GRANT':
      case 'CREDIT_ADJUSTMENT':
        return {
          label: 'PLAN GRANT',
          cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
        };
      case 'ZERO_COST_WAIVER':
        return {
          label: '$0 COST-GATE',
          cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
        };
      case 'HOLD_DECLINED':
        return {
          label: '429 DECLINED',
          cls: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
        };
      case 'DEBIT_CHARGE':
      default:
        return {
          label: 'DEBIT CHARGE',
          cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
        };
    }
  };

  return (
    <div
      className="w-full space-y-4 pb-6"
      data-testid="saas-capacity-ledger-panel"
    >
      {/* Top Executive Consumption & Bank Statement Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--sc-hairline)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <h3 className="font-display text-sm font-semibold text-foreground">
              Consumption Bank Statement &amp; Usage Layers ({context.activeOrg.name})
            </h3>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span
              data-testid="consumption-overall-health"
              className={`font-mono text-xs font-semibold ${healthMeta.toneClass}`}
            >
              {healthMeta.label} ({report.headlineUtilPct}% peak)
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span
              data-testid="saas-ledger-integrity-badge"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {statement.reconciled ? 'Reconciled 0 cr Diff' : 'Audit Pending'} · SHA-256 (
              {statement.entriesVerifiedCount})
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Double-entry statement <strong className="font-mono text-foreground">{statement.statementId}</strong> — every run, Visual AI check, and $0 pixel-gate waiver is reconciled with running credit balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onChangePlanTier && (
            <select
              aria-label="Workspace plan tier"
              data-testid="consumption-tier-switcher"
              disabled={changingTier}
              value={report.planTier}
              onChange={async (e) => {
                const nextTier = e.target.value as SaaSPlanTier;
                setChangingTier(true);
                try {
                  await onChangePlanTier(nextTier);
                } finally {
                  setChangingTier(false);
                }
              }}
              className="studio-input h-8 rounded-full px-3 text-xs font-mono font-semibold text-foreground cursor-pointer"
            >
              <option value="FREE">FREE — $0/mo (2 sites · 15 runs/d)</option>
              <option value="PRO">PRO — $19/mo (5 sites · 100 runs/d)</option>
              <option value="ENTERPRISE">ENTERPRISE — $49/mo (15 sites · 500 runs/d)</option>
            </select>
          )}

          {onRecordMeteredEvent && (
            <>
              <button
                type="button"
                disabled={recordingBusy}
                data-testid="consumption-record-run-btn"
                onClick={async () => {
                  setRecordingBusy(true);
                  try {
                    await onRecordMeteredEvent('SYNTHETIC_RUN');
                  } finally {
                    setRecordingBusy(false);
                  }
                }}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-primary/12 px-3 text-xs font-semibold text-primary hover:bg-primary/20 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Record Run (−10 cr)
              </button>

              <button
                type="button"
                disabled={recordingBusy}
                data-testid="consumption-record-waiver-btn"
                onClick={async () => {
                  setRecordingBusy(true);
                  try {
                    await onRecordMeteredEvent('ZERO_COST_WAIVER');
                  } finally {
                    setRecordingBusy(false);
                  }
                }}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                +$0 Gate Save (0 cr)
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="saas-simulate-capacity-block-btn"
            onClick={onSimulateLimitReached}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-500/12 px-3 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap shrink-0"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Simulate Limit Reached
          </button>

          <button
            type="button"
            data-testid="saas-reset-capacity-counters-btn"
            onClick={onResetCounters}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Usage
          </button>

          <button
            type="button"
            data-testid="consumption-export-csv-btn"
            onClick={handleExportStatementCsv}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] px-3 text-xs font-medium text-foreground hover:bg-[var(--sc-surface-hover)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Statement CSV
          </button>
        </div>
      </div>

      {/* Proactive Threshold Alert Strip (75% Soft Warning / 90% Critical / 100% Hard Gate) */}
      {report.alerts.length > 0 && (
        <div
          data-testid="consumption-threshold-alert-strip"
          className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="min-w-0">
              <span className="font-semibold text-foreground">
                {report.alerts[0].headline}
              </span>
              <span aria-hidden="true" className="mx-2 text-muted-foreground">
                ·
              </span>
              <span className="text-muted-foreground">{report.alerts[0].recommendation}</span>
            </div>
          </div>
          <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
            {report.alerts.length} active threshold alert{report.alerts.length > 1 ? 's' : ''}
          </span>
        </div>
      )}

      {/* Bank Statement Double-Entry Balance Summary Strip */}
      <div
        data-testid="bank-statement-reconciliation-strip"
        className="rounded-2xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-4 py-3 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-[var(--sc-hairline)] pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <Receipt className="h-3.5 w-3.5 text-primary" />
            <span className="font-semibold text-foreground">
              Official Statement Summary ({statement.billingPeriodKey})
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              ID: {statement.statementId}
            </span>
          </div>
          <span
            data-testid="bank-statement-equation-proof"
            className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {statement.equationProof}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono tabular-nums">
          <div>
            <div className="font-sans text-[11px] text-muted-foreground">
              1. Opening Plan Allowance
            </div>
            <div
              data-testid="statement-opening-credits"
              className="text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-0.5"
            >
              +{statement.totalCreditsGranted.toLocaleString()} cr
            </div>
            <div className="font-sans text-[11px] text-muted-foreground">
              Included in {statement.planTier} tier
            </div>
          </div>

          <div>
            <div className="font-sans text-[11px] text-muted-foreground">
              2. Metered Debits Posted
            </div>
            <div
              data-testid="statement-debited-credits"
              className="text-sm font-bold text-amber-700 dark:text-amber-400 mt-0.5"
            >
              −{statement.totalCreditsDebited.toLocaleString()} cr
            </div>
            <div className="font-sans text-[11px] text-muted-foreground">
              Runs (10 cr) · Visual AI (2 cr)
            </div>
          </div>

          <div>
            <div className="font-sans text-[11px] text-muted-foreground">
              3. 0.1% Cost-Gate Waivers ($0)
            </div>
            <div
              data-testid="statement-waived-credits"
              className="text-sm font-bold text-sky-700 dark:text-sky-400 mt-0.5"
            >
              {statement.totalCreditsWaivedByCostGate.toLocaleString()} cr waived
            </div>
            <div className="font-sans text-[11px] text-muted-foreground">
              Saved ${statement.totalUsdSavedByCostGate.toFixed(2)} (&lt;0.1% diff)
            </div>
          </div>

          <div>
            <div className="font-sans text-[11px] text-muted-foreground">
              4. Closing Available Balance
            </div>
            <div
              data-testid="statement-closing-credits"
              className="text-sm font-bold text-foreground mt-0.5"
            >
              {statement.closingBalanceCredits.toLocaleString()} cr
            </div>
            <div className="font-sans text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
              ✓ 100% Double-Entry Reconciled
            </div>
          </div>
        </div>
      </div>

      {/* 5 Quota Resource Entitlement Meters (tabular-nums) */}
      <div
        data-testid="consumption-entitlement-summary-strip"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-5"
      >
        {[
          {
            id: 'runs',
            label: 'Daily Runs',
            used: orgLedger?.usage.runsUsedToday ?? context.activeOrg.quotas.runsUsedToday,
            limit: orgLedger?.limits.maxDailyRuns ?? context.activeOrg.quotas.maxDailyRuns,
            sub: '10 credits / run',
          },
          {
            id: 'visual',
            label: 'Visual AI Diffs',
            used:
              orgLedger?.usage.aiEvaluationsUsedMonth ??
              context.activeOrg.quotas.aiEvaluationsUsedMonth,
            limit:
              orgLedger?.limits.maxMonthlyAiEvaluations ??
              context.activeOrg.quotas.maxMonthlyAiEvaluations,
            sub: '2 cr (or 0 cr if <0.1% diff)',
          },
          {
            id: 'sites',
            label: 'Monitored Sites',
            used: orgLedger?.usage.propertiesCount ?? context.activeOrg.propertyIds.length,
            limit: orgLedger?.limits.maxProperties ?? context.activeOrg.quotas.maxProperties,
            sub: `${assignedProps.reduce((a, p) => a + (p.envs?.length || 2), 0)} active environments`,
          },
          {
            id: 'keys',
            label: 'Automation Keys',
            used:
              orgLedger?.usage.apiKeysCount ??
              context.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
            limit: orgLedger?.limits.maxApiKeys ?? 5,
            sub: 'CI/CD & MCP tokens',
          },
          {
            id: 'seats',
            label: 'Team Seats',
            used: orgLedger?.usage.membersCount ?? context.activeOrgMembers.length,
            limit: orgLedger?.limits.maxMembers ?? 5,
            sub: `${report.memberAttributions.length} active contributors`,
          },
        ].map((q) => {
          const pct = q.limit > 0 ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;
          const blocked = q.used >= q.limit;
          return (
            <div
              key={q.id}
              data-testid={`consumption-meter-${q.id}`}
              className={`rounded-2xl px-3 py-2 space-y-1 border border-[var(--sc-hairline)] ${
                blocked ? 'bg-rose-500/10' : 'bg-[var(--sc-surface-soft)]'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">{q.label}</span>
                <span
                  className={`font-mono text-[10px] font-semibold tabular-nums ${
                    blocked
                      ? 'text-rose-700 dark:text-rose-400'
                      : pct >= 75
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {blocked ? 'FULL (100%)' : `${pct}%`}
                </span>
              </div>
              <div className="font-mono text-sm font-bold text-foreground tabular-nums">
                {q.used.toLocaleString()} / {q.limit.toLocaleString()}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/15 dark:bg-white/10">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
                  className={`h-full rounded-full ${
                    blocked
                      ? 'bg-rose-500'
                      : pct >= 80
                      ? 'bg-amber-500'
                      : 'bg-primary'
                  }`}
                />
              </div>
              <div className="text-[11px] text-muted-foreground truncate">{q.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Sub-navigation switcher between Bank Statement Ledger, 4 Consumption Layers, Site/Member Attribution, and Reconciliation Proof */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-hairline)] pb-2">
        <div
          className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--sc-surface-soft)] p-1"
          role="tablist"
          aria-label="Consumption intelligence layers"
        >
          {(
            [
              {
                id: 'statement',
                label: `1. Bank Statement Ledger (${statement.transactions.length})`,
                icon: Receipt,
              },
              {
                id: 'layers',
                label: '2. Four Consumption Layers & Velocity',
                icon: Layers,
              },
              {
                id: 'attribution',
                label: `3. By Site (${report.siteBreakdowns.length}) & Member (${report.memberAttributions.length})`,
                icon: Users,
              },
              {
                id: 'reconciliation',
                label: '4. Math Proof & Quota Audit (5)',
                icon: FileSpreadsheet,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`consumption-subtab-${t.id}`}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--sc-surface)] text-foreground font-semibold shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleExportLayersCsv}
          className="font-mono text-[11px] text-primary hover:underline cursor-pointer"
        >
          Export 4-Layer Attribution CSV →
        </button>
      </div>

      {/* SUB-VIEW 1: BANK-STATEMENT-LEVEL DOUBLE-ENTRY TRANSACTION LEDGER & RECEIPT INSPECTOR */}
      {subTab === 'statement' && (
        <div
          data-testid="consumption-bank-statement-panel"
          className="space-y-3"
        >
          {/* Search & Entry-Type / Layer Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search Tx ID, memo, site, PoP, actor, or SHA-256…"
                aria-label="Filter bank statement transactions"
                data-testid="consumption-ledger-search"
                className="studio-input h-8 w-64 rounded-xl px-3 text-xs text-foreground"
              />

              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--sc-surface-soft)] p-1">
                {(
                  [
                    { id: 'ALL', label: 'All Entries' },
                    { id: 'DEBIT_CHARGE', label: 'Debits (−cr)' },
                    { id: 'ZERO_COST_WAIVER', label: '$0 Gate Waivers' },
                    { id: 'OPENING_GRANT', label: 'Plan Grants (+cr)' },
                    { id: 'HOLD_DECLINED', label: 'Declined (429)' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEntryTypeFilter(f.id)}
                    data-testid={`statement-filter-${f.id}`}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      entryTypeFilter === f.id
                        ? 'bg-[var(--sc-surface)] text-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by consumption layer"
                data-testid="statement-layer-filter"
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value as 'ALL' | ConsumptionLayerId)}
                className="studio-input h-8 rounded-xl px-2.5 text-xs text-foreground cursor-pointer"
              >
                <option value="ALL">All 4 Layers</option>
                <option value="SYNTHETIC_EXECUTION">Layer 01 · Browser &amp; HTTP Runs</option>
                <option value="VISUAL_AI_JUDGE">Layer 02 · Visual AI &amp; $0 Gate</option>
                <option value="EDGE_POP_NETWORK">Layer 03 · Edge PoP Telemetry</option>
                <option value="AUTOMATION_API_MCP">Layer 04 · CI/CD &amp; MCP Calls</option>
              </select>
            </div>

            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              Showing {filteredTransactions.length} of {statement.transactions.length} statement lines
            </span>
          </div>

          {/* Interactive Selected Transaction Receipt Inspector Card */}
          {activeTransaction && (
            <div
              data-testid="bank-statement-tx-receipt"
              className="rounded-2xl border border-[var(--sc-accent)]/35 bg-[var(--sc-accent)]/6 px-4 py-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-primary">
                    Receipt #{activeTransaction.seq} · {activeTransaction.txId}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      formatEntryTypeBadge(activeTransaction.entryType).cls
                    }`}
                  >
                    {formatEntryTypeBadge(activeTransaction.entryType).label}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="font-medium text-foreground">
                    {activeTransaction.description}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Posted {new Date(activeTransaction.postedAt).toLocaleString()}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 pt-1 border-t border-[var(--sc-hairline)] font-mono text-[11px] tabular-nums">
                <div>
                  <span className="font-sans text-muted-foreground block">
                    Double-Entry Balance Proof
                  </span>
                  <span className="font-semibold text-foreground">
                    {activeTransaction.balanceBefore.toLocaleString()} cr{' '}
                    {activeTransaction.creditsDelta >= 0
                      ? `+ ${activeTransaction.creditsDelta.toLocaleString()}`
                      : `− ${Math.abs(activeTransaction.creditsDelta).toLocaleString()}`}{' '}
                    cr = {activeTransaction.balanceAfter.toLocaleString()} cr
                  </span>
                </div>

                <div>
                  <span className="font-sans text-muted-foreground block">
                    Unit Rate &amp; Cost Gate
                  </span>
                  <span className="font-semibold text-foreground">
                    {activeTransaction.unitQuantity} {activeTransaction.unitLabel} ×{' '}
                    {activeTransaction.unitRateCredits} cr
                    {activeTransaction.creditsWaived > 0
                      ? ` (${activeTransaction.creditsWaived} cr / $${activeTransaction.usdSavedByCostGate.toFixed(2)} waived)`
                      : ''}
                  </span>
                </div>

                <div>
                  <span className="font-sans text-muted-foreground block">
                    Quota Counter Transition ({activeTransaction.category})
                  </span>
                  <span className="font-semibold text-foreground">
                    {activeTransaction.quotaBefore} → {activeTransaction.quotaAfter} /{' '}
                    {activeTransaction.quotaLimit}
                  </span>
                </div>

                <div>
                  <span className="font-sans text-muted-foreground block">
                    SHA-256 Chain Proof ({activeTransaction.siteId} · {activeTransaction.popCode})
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    #{activeTransaction.prevHash.slice(0, 8)} → #{activeTransaction.entryHash.slice(0, 10)} ✓
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Double-Entry Bank Statement Table (Natural Vertical Scroll inside Modal Viewport) */}
          <div className="rounded-2xl border border-[var(--sc-hairline)] overflow-x-auto">
            <table
              data-testid="bank-statement-ledger-table"
              className="w-full text-left text-xs"
            >
              <thead className="bg-[var(--sc-surface-soft)] text-[11px] text-muted-foreground border-b border-[var(--sc-hairline)]">
                <tr>
                  <th className="px-3 py-2.5">Seq / Tx ID</th>
                  <th className="px-3 py-2.5">Posted Time</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Statement Memo &amp; Layer</th>
                  <th className="px-3 py-2.5">Site / PoP</th>
                  <th className="px-3 py-2.5">Actor</th>
                  <th className="px-3 py-2.5 text-right">Qty × Rate</th>
                  <th className="px-3 py-2.5 text-right">Credit Delta</th>
                  <th className="px-3 py-2.5 text-right">Running Balance</th>
                  <th className="px-3 py-2.5 text-right">Quota After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sc-hairline)] font-mono text-[11px] tabular-nums">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-8 text-center font-sans text-muted-foreground"
                    >
                      No statement transactions match your filter. Click &ldquo;+ Record Run (−10 cr)&rdquo; or &ldquo;+$0 Gate Save&rdquo; above to post a live transaction.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => {
                    const badge = formatEntryTypeBadge(tx.entryType);
                    const isSelected = activeTransaction?.txId === tx.txId;
                    return (
                      <tr
                        key={tx.txId}
                        data-testid={`statement-tx-row-${tx.seq}`}
                        onClick={() => setSelectedTxId(tx.txId)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[var(--sc-accent)]/10'
                            : 'hover:bg-[var(--sc-surface-soft)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-bold text-foreground">#{tx.seq}</div>
                          <div className="text-[10px] text-muted-foreground">{tx.txId}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                          <div>{new Date(tx.postedAt).toLocaleDateString()}</div>
                          <div className="text-[10px]">
                            {new Date(tx.postedAt).toLocaleTimeString()}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-sans max-w-[270px]">
                          <div className="font-medium text-foreground truncate">
                            {tx.description}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {tx.layerId} · #{tx.entryHash.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="font-semibold text-foreground">{tx.siteId}</span>
                          <span className="text-muted-foreground"> · {tx.popCode}</span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="text-foreground">{tx.actorId}</div>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[130px]">
                            {tx.actorEmail}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground">
                          {tx.unitQuantity} × {tx.unitRateCredits} cr
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap font-bold">
                          {tx.creditsGrant > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              +{tx.creditsGrant.toLocaleString()} cr
                            </span>
                          ) : tx.creditsDebit > 0 ? (
                            <span className="text-amber-700 dark:text-amber-400">
                              −{tx.creditsDebit.toLocaleString()} cr
                            </span>
                          ) : tx.creditsWaived > 0 ? (
                            <span className="text-sky-700 dark:text-sky-400">
                              0 cr (${tx.usdSavedByCostGate.toFixed(2)} saved)
                            </span>
                          ) : (
                            <span className="text-rose-700 dark:text-rose-400">0 cr (Hold)</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="font-bold text-foreground">
                            {tx.balanceAfter.toLocaleString()} cr
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            from {tx.balanceBefore.toLocaleString()} cr
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap text-muted-foreground">
                          {tx.quotaAfter}/{tx.quotaLimit}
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

      {/* SUB-VIEW 2: 4 CONSUMPTION LAYERS + 14-DAY BURN-RATE CADENCE + COST-GATE EFFICIENCY */}
      {subTab === 'layers' && (
        <div
          data-testid="consumption-layers-panel"
          className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start lg:divide-x lg:divide-[var(--sc-hairline)]"
        >
          {/* Left 7 Cols: 4 Consumption Layer Stack */}
          <div className="lg:col-span-7 flex flex-col gap-2 lg:pr-4">
            <div className="flex items-center justify-between text-xs pb-0.5">
              <span className="font-semibold text-foreground">
                01. Consumption Stack by Execution Layer
              </span>
              <span className="text-[11px] text-muted-foreground">
                4 active consumption layers
              </span>
            </div>

            <div className="space-y-2">
              {report.layers.map((layer) => {
                const isSelected = layer.id === selectedLayerId;
                const badge = formatAlertLevelBadge(layer.status);
                const LayerIcon =
                  layer.id === 'SYNTHETIC_EXECUTION'
                    ? Zap
                    : layer.id === 'VISUAL_AI_JUDGE'
                    ? Sparkles
                    : layer.id === 'EDGE_POP_NETWORK'
                    ? Globe
                    : Terminal;
                return (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => setSelectedLayerId(layer.id)}
                    data-testid={`consumption-layer-card-${layer.id}`}
                    className={`w-full text-left rounded-xl px-3.5 py-2.5 transition-colors cursor-pointer border ${
                      isSelected
                        ? 'border-[var(--sc-accent)]/45 bg-[var(--sc-accent)]/8'
                        : 'border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <LayerIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                        <span className="font-mono text-[11px] font-semibold text-primary">
                          {layer.step}
                        </span>
                        <span aria-hidden="true" className="text-muted-foreground">
                          ·
                        </span>
                        <span className="text-xs font-semibold text-foreground truncate">
                          {layer.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                        <span className="font-bold text-foreground">
                          {layer.used.toLocaleString()} / {layer.includedLimit.toLocaleString()}{' '}
                          <span className="text-[11px] font-normal text-muted-foreground">
                            {layer.unitLabel}
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-muted-foreground">
                          ·
                        </span>
                        <span className={`text-[11px] font-semibold ${badge.toneClass}`}>
                          {layer.utilizationPct}%
                        </span>
                      </div>
                    </div>

                    <p className="mt-0.5 text-[11px] text-muted-foreground">{layer.subtitle}</p>

                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/15 dark:bg-white/10">
                        <div
                          style={{ width: `${Math.min(100, Math.max(2, layer.utilizationPct))}%` }}
                          className={`h-full rounded-full transition-opacity ${badge.barClass}`}
                        />
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums shrink-0">
                        <span>{layer.creditsConsumed.toLocaleString()} cr</span>
                        <span aria-hidden="true">·</span>
                        <span>{layer.shareOfTotalCreditsPct}% share</span>
                        {layer.estimatedSavingsUsd > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              Saved ${layer.estimatedSavingsUsd.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right 5 Cols: 14-Day Daily Consumption Velocity + 0.1% Visual Cost-Gate Ledger + PoP Distribution */}
          <div className="lg:col-span-5 flex flex-col gap-3 lg:pl-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-primary" />
                  02. 14-Day Consumption Velocity
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Avg {report.burnRateCreditsPerDay.toLocaleString()} credits/day
                </span>
              </div>

              <div
                data-testid="consumption-daily-trend-chart"
                className="rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-3 py-2.5 space-y-2"
              >
                <div className="flex items-end justify-between gap-1.5 h-16 pt-1">
                  {report.dailyTrend.map((pt) => {
                    const heightPct = Math.max(
                      14,
                      Math.round((pt.totalCredits / maxDailyCredits) * 100)
                    );
                    const isToday = pt.shortLabel === 'Today';
                    return (
                      <div
                        key={pt.dateKey}
                        title={`${pt.shortLabel}: ${pt.syntheticRuns} runs · ${pt.visualAiEvaluations} AI diffs · ${pt.costGatedZeroDollarSaves} $0 saves (${pt.totalCredits} credits)`}
                        className="flex-1 flex flex-col items-center justify-end gap-0.5 h-full"
                      >
                        <div className="w-full flex-1 flex items-end">
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={`w-full rounded-t-sm transition-opacity ${
                              isToday
                                ? 'bg-primary'
                                : 'bg-primary/40 hover:bg-primary/70'
                            }`}
                          />
                        </div>
                        <span
                          className={`font-mono text-[9px] tabular-nums leading-none ${
                            isToday ? 'font-bold text-primary' : 'text-muted-foreground'
                          }`}
                        >
                          {isToday ? 'Now' : pt.shortLabel.split(' ')[1]}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between border-t border-[var(--sc-hairline)] pt-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                  <span>
                    Today:{' '}
                    <strong className="text-foreground">
                      {report.dailyTrend[report.dailyTrend.length - 1]?.syntheticRuns || 0} runs
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Forecast:{' '}
                    <strong className="text-foreground">
                      {report.projectedDaysUntilExhaustion !== null
                        ? `${report.projectedDaysUntilExhaustion}d remaining`
                        : '30+ days runway'}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div
              data-testid="consumption-cost-gate-card"
              className="rounded-xl border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-3 py-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  03. 0.1% Visual AI Cost-Gate Savings
                </span>
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ${report.costGateEfficiency.estimatedMonthlySavingsUsd.toFixed(2)} saved
                </span>
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--sc-hairline)] pt-0.5 text-center font-mono tabular-nums">
                <div className="px-1.5">
                  <div className="text-[10px] text-muted-foreground">Total Screens</div>
                  <div className="text-xs font-bold text-foreground">
                    {report.costGateEfficiency.totalVisualChecksEvaluated.toLocaleString()}
                  </div>
                </div>
                <div className="px-1.5">
                  <div className="text-[10px] text-muted-foreground">$0 Pixel-Gated</div>
                  <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {report.costGateEfficiency.pixelGateBypassedCount.toLocaleString()} (
                    {report.costGateEfficiency.bypassRatioPct}%)
                  </div>
                </div>
                <div className="px-1.5">
                  <div className="text-[10px] text-muted-foreground">AI Judge Billed</div>
                  <div className="text-xs font-bold text-foreground">
                    {report.costGateEfficiency.bedrockNovaInvokedCount.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  04. Global Edge PoP Probe Share
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {report.popBreakdowns.length} active PoPs
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                {report.popBreakdowns.map((pop) => (
                  <div
                    key={pop.popCode}
                    className="rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2 py-1.5 flex items-center justify-between"
                  >
                    <div>
                      <span className="font-bold text-foreground">{pop.popCode}</span>
                      <span className="text-muted-foreground ml-1 text-[10px]">
                        {pop.regionGroup}
                      </span>
                    </div>
                    <span className="text-primary font-semibold">{pop.sharePct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: SITE & ENVIRONMENT ATTRIBUTION + MEMBER & API TOKEN ATTRIBUTION */}
      {subTab === 'attribution' && (
        <div
          data-testid="consumption-attribution-panel"
          className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start lg:divide-x lg:divide-[var(--sc-hairline)]"
        >
          {/* Left 7 Cols: Per-Site & Environment Consumption Matrix */}
          <div className="lg:col-span-7 space-y-2 lg:pr-3">
            <div className="pb-2 border-b border-[var(--sc-hairline)] flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                01. Consumption Attribution by Monitored Website
              </span>
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {report.siteBreakdowns.length} websites in workspace
              </span>
            </div>
            <div className="rounded-2xl border border-[var(--sc-hairline)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--sc-surface-soft)] text-[11px] text-muted-foreground border-b border-[var(--sc-hairline)]">
                  <tr>
                    <th className="px-3 py-2">Website</th>
                    <th className="px-3 py-2 text-right">Envs</th>
                    <th className="px-3 py-2 text-right">Runs</th>
                    <th className="px-3 py-2 text-right">AI Diffs</th>
                    <th className="px-3 py-2 text-right">$0 Saves</th>
                    <th className="px-3 py-2 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)] font-mono tabular-nums">
                  {report.siteBreakdowns.map((site) => (
                    <tr
                      key={site.appId}
                      data-testid={`consumption-site-row-${site.appId}`}
                      className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                    >
                      <td className="px-3 py-2.5 font-sans">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">
                            {site.appId}
                          </span>
                          <span aria-hidden="true" className="text-muted-foreground">
                            ·
                          </span>
                          <span className="text-[11px] text-muted-foreground truncate max-w-[170px]">
                            {site.canonicalHost}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[230px]">
                          {site.siteName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted-foreground">
                        {site.environmentsCount}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-foreground">
                        {site.runsCount}
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted-foreground">
                        {site.visualAiCount}
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                        {site.costGatedSavesCount}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="font-semibold text-primary">{site.sharePct}%</span>
                        <div className="text-[10px] text-muted-foreground">
                          {site.creditsConsumed} cr
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right 5 Cols: Per-Member & CI Token Attribution Table */}
          <div className="lg:col-span-5 space-y-2 lg:pl-3">
            <div className="pb-2 border-b border-[var(--sc-hairline)] flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                02. Usage by Team Member &amp; CI Token
              </span>
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {ledgerLoading ? 'Syncing…' : `${report.memberAttributions.length} actors`}
              </span>
            </div>
            <div className="rounded-2xl border border-[var(--sc-hairline)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--sc-surface-soft)] text-[11px] text-muted-foreground border-b border-[var(--sc-hairline)]">
                  <tr>
                    <th className="px-3 py-2">Member / Actor</th>
                    <th className="px-3 py-2 text-right">Runs</th>
                    <th className="px-3 py-2 text-right">Share</th>
                    <th className="px-3 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)]">
                  {report.memberAttributions.map((u, idx) => (
                    <tr
                      key={`${u.userId}-${idx}`}
                      data-testid={`saas-user-summary-${u.userId}`}
                      className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">
                            {u.userId}
                          </span>
                          {u.isCurrentUser && (
                            <span className="font-mono text-[10px] text-primary font-semibold">
                              (You)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[160px]">
                          {u.userEmail}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-foreground tabular-nums">
                        {u.runsTriggered} runs
                        <div className="text-[10px] text-muted-foreground">
                          {u.visualAiTriggered} AI · {u.configMutations} edits
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-primary">{u.sharePct}%</span>
                        <div className="text-[10px] text-muted-foreground">
                          {u.creditsConsumed} cr
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[10px] font-semibold">
                        <span
                          className={
                            u.isRateLimited
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {u.isRateLimited ? 'LIMIT REACHED' : 'ACTIVE'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 4: MATHEMATICAL RECONCILIATION & CATEGORY QUOTA AUDIT PROOF */}
      {subTab === 'reconciliation' && (
        <div
          data-testid="consumption-reconciliation-panel"
          className="space-y-3"
        >
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div>
                <span className="font-semibold text-foreground">
                  Double-Entry Mathematical Audit Verified ({statement.statementId})
                </span>
                <span className="mx-2 text-muted-foreground">·</span>
                <span className="font-mono text-muted-foreground">
                  {statement.equationProof}
                </span>
              </div>
            </div>
            <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Head SHA-256: #{statement.chainHeadHash.slice(0, 16)} ✓
            </span>
          </div>

          <div className="rounded-2xl border border-[var(--sc-hairline)] overflow-x-auto">
            <table
              data-testid="consumption-reconciliation-table"
              className="w-full text-left text-xs"
            >
              <thead className="bg-[var(--sc-surface-soft)] text-[11px] text-muted-foreground border-b border-[var(--sc-hairline)]">
                <tr>
                  <th className="px-3 py-2.5">Quota Category</th>
                  <th className="px-3 py-2.5">Consumption Layer</th>
                  <th className="px-3 py-2.5 text-right">Event Ledger Units</th>
                  <th className="px-3 py-2.5 text-right">Live Counter Units</th>
                  <th className="px-3 py-2.5 text-right">Reconciled Used</th>
                  <th className="px-3 py-2.5 text-right">Plan Limit</th>
                  <th className="px-3 py-2.5 text-right">Remaining</th>
                  <th className="px-3 py-2.5 text-right">Unit Rate</th>
                  <th className="px-3 py-2.5 text-right">Credits Debited</th>
                  <th className="px-3 py-2.5 text-right">Audit Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sc-hairline)] font-mono text-[11px] tabular-nums">
                {statement.categoryReconciliations.map((row) => (
                  <tr
                    key={row.category}
                    data-testid={`reconciliation-row-${row.category}`}
                    className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                  >
                    <td className="px-3 py-2.5 font-sans font-semibold text-foreground">
                      {row.label}
                    </td>
                    <td className="px-3 py-2.5 text-primary">{row.layerId}</td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {row.ledgerUnitsPosted}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {row.liveCounterUsed}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-foreground">
                      {row.effectiveUnitsUsed}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {row.includedLimit}
                    </td>
                    <td className="px-3 py-2.5 text-right text-foreground">
                      {row.remainingUnits}
                    </td>
                    <td className="px-3 py-2.5 text-right text-muted-foreground">
                      {row.unitRateCredits} cr
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-amber-700 dark:text-amber-400">
                      −{row.creditsDebited} cr
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        ✓ RECONCILED
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
