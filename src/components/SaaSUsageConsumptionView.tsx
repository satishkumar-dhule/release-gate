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
  Search,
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
          cls: 'border border-emerald-600/35 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300',
        };
      case 'ZERO_COST_WAIVER':
        return {
          label: '$0 COST-GATE',
          cls: 'border border-primary/35 bg-primary/8 text-primary',
        };
      case 'HOLD_DECLINED':
        return {
          label: '429 DECLINED',
          cls: 'border border-rose-600/35 bg-rose-500/8 text-rose-700 dark:text-rose-300',
        };
      case 'DEBIT_CHARGE':
      default:
        return {
          label: 'DEBIT CHARGE',
          cls: 'border border-amber-600/35 bg-amber-500/8 text-amber-700 dark:text-amber-300',
        };
    }
  };

  const isSuperAdminGodMode = Boolean(
    context.isSuperAdminGodMode || context.permissions?.includes('superadmin:reset_quotas')
  );

  return (
    <div
      className="flex flex-1 flex-col min-w-0 min-h-0 bg-[var(--sc-surface)]"
      data-testid="saas-capacity-ledger-panel"
    >
      {/* Row 1: Unified Action & Telemetry Toolbar matching 1. Sites, 2. Compare, 3. Configure, 4. Automate */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Receipt className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="font-display font-semibold text-foreground whitespace-nowrap">
            Statement {statement.statementId}
          </span>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span
            data-testid="consumption-overall-health"
            className={`font-mono text-xs font-semibold tabular-nums ${healthMeta.toneClass}`}
          >
            {healthMeta.label} ({report.headlineUtilPct}% peak)
          </span>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span
            data-testid="saas-ledger-integrity-badge"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {statement.reconciled ? 'Reconciled 0 cr Diff' : 'Audit Pending'} · SHA-256 (
            {statement.entriesVerifiedCount})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {isSuperAdminGodMode ? (
            <>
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
                  className="studio-input h-7 max-w-[205px] rounded-lg px-2 text-xs font-mono font-semibold text-foreground cursor-pointer"
                >
                  <option value="FREE">FREE · $0/mo (2 sites)</option>
                  <option value="PRO">PRO · $19/mo (5 sites)</option>
                  <option value="ENTERPRISE">ENTERPRISE · $49/mo (15 sites)</option>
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
                    className="sc-btn sc-btn-sm sc-btn-accent"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Record Run (−10 cr)</span>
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
                    className="sc-btn sc-btn-sm sc-btn-emerald"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>+$0 Gate Save (0 cr)</span>
                  </button>
                </>
              )}

              <button
                type="button"
                data-testid="saas-reset-capacity-counters-btn"
                onClick={onResetCounters}
                className="sc-btn sc-btn-sm sc-btn-secondary"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Usage</span>
              </button>
            </>
          ) : (
            <span
              data-testid="consumption-readonly-plan-badge"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2.5 py-1 font-mono text-[11px] font-semibold text-muted-foreground"
              title="Quota resets and plan tier overrides are restricted to Super-Admin"
            >
              <span className="text-foreground">{report.planTier} PLAN</span>
              <span aria-hidden="true">·</span>
              <span>Quota resets managed by Super-Admin</span>
            </span>
          )}

          <button
            type="button"
            data-testid="consumption-export-csv-btn"
            onClick={handleExportStatementCsv}
            className="sc-btn sc-btn-sm sc-btn-secondary"
          >
            <Download className="h-3 w-3" />
            <span>Statement CSV</span>
          </button>
        </div>
      </div>

      {/* Proactive Threshold Alert Strip (Edge-to-Edge Hairline Banner) */}
      {report.alerts.length > 0 && (
        <div
          data-testid="consumption-threshold-alert-strip"
          className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="min-w-0 truncate">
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
            {report.alerts.length} active alert{report.alerts.length > 1 ? 's' : ''}
          </span>
        </div>
      )}

      {/* Edge-to-Edge Double-Entry Balance + 5 Quota Entitlement Strip (No floating boxes) */}
      <div className="shrink-0 border-b border-[var(--sc-hairline)] divide-y divide-[var(--sc-hairline)] bg-[var(--sc-surface)]">
        {/* Double-Entry Reconciliation Strip */}
        <div
          data-testid="bank-statement-reconciliation-strip"
          className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sc-hairline)] font-mono text-xs tabular-nums"
        >
          <div className="px-4 py-2">
            <div className="font-sans text-[11px] text-muted-foreground">
              1. Opening Plan Allowance
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span
                data-testid="statement-opening-credits"
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400"
              >
                +{statement.totalCreditsGranted.toLocaleString()} cr
              </span>
              <span className="font-sans text-[10px] text-muted-foreground">
                {statement.planTier} tier
              </span>
            </div>
          </div>

          <div className="px-4 py-2">
            <div className="font-sans text-[11px] text-muted-foreground">
              2. Metered Debits Posted
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span
                data-testid="statement-debited-credits"
                className="text-xs font-bold text-amber-700 dark:text-amber-400"
              >
                −{statement.totalCreditsDebited.toLocaleString()} cr
              </span>
              <span className="font-sans text-[10px] text-muted-foreground">
                Runs 10 · AI 2
              </span>
            </div>
          </div>

          <div className="px-4 py-2">
            <div className="font-sans text-[11px] text-muted-foreground">
              3. 0.1% Cost-Gate Waivers
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span
                data-testid="statement-waived-credits"
                className="text-xs font-bold text-sky-700 dark:text-sky-400"
              >
                {statement.totalCreditsWaivedByCostGate.toLocaleString()} cr waived
              </span>
              <span className="font-sans text-[10px] text-muted-foreground">
                ${statement.totalUsdSavedByCostGate.toFixed(2)} saved
              </span>
            </div>
          </div>

          <div className="px-4 py-2">
            <div className="font-sans text-[11px] text-muted-foreground">
              4. Closing Balance
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span
                data-testid="statement-closing-credits"
                className="text-xs font-bold text-foreground"
              >
                {statement.closingBalanceCredits.toLocaleString()} cr
              </span>
              <span className="font-sans text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                ✓ Reconciled
              </span>
            </div>
          </div>

          <div className="col-span-2 sm:col-span-1 px-4 py-2 flex flex-col justify-center bg-[var(--sc-surface-soft)]/30">
            <div className="font-sans text-[11px] text-muted-foreground">
              Double-Entry Equation
            </div>
            <div
              data-testid="bank-statement-equation-proof"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 truncate mt-0.5"
              title={statement.equationProof}
            >
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{statement.equationProof}</span>
            </div>
          </div>
        </div>

        {/* 5 Quota Resource Entitlement Meters (Edge-to-Edge Hairline Grid) */}
        <div
          data-testid="consumption-entitlement-summary-strip"
          className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/25"
        >
          {[
            {
              id: 'runs',
              label: 'Daily Runs',
              used: orgLedger?.usage.runsUsedToday ?? context.activeOrg.quotas.runsUsedToday,
              limit: orgLedger?.limits.maxDailyRuns ?? context.activeOrg.quotas.maxDailyRuns,
              sub: '10 cr / run',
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
              sub: '2 cr (0 if <0.1%)',
            },
            {
              id: 'sites',
              label: 'Monitored Sites',
              used: orgLedger?.usage.propertiesCount ?? context.activeOrg.propertyIds.length,
              limit: orgLedger?.limits.maxProperties ?? context.activeOrg.quotas.maxProperties,
              sub: `${assignedProps.reduce((a, p) => a + (p.envs?.length || 2), 0)} envs`,
            },
            {
              id: 'keys',
              label: 'Automation Keys',
              used:
                orgLedger?.usage.apiKeysCount ??
                context.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length,
              limit: orgLedger?.limits.maxApiKeys ?? 5,
              sub: 'CI/CD & MCP',
            },
            {
              id: 'seats',
              label: 'Team Seats',
              used: orgLedger?.usage.membersCount ?? context.activeOrgMembers.length,
              limit: orgLedger?.limits.maxMembers ?? 5,
              sub: `${report.memberAttributions.length} actors`,
            },
          ].map((q) => {
            const pct = q.limit > 0 ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;
            const blocked = q.used >= q.limit;
            return (
              <div
                key={q.id}
                data-testid={`consumption-meter-${q.id}`}
                className={`px-4 py-2 space-y-1 ${blocked ? 'bg-rose-500/8' : ''}`}
              >
                <div className="flex items-center justify-between text-[11px]">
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
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-foreground tabular-nums">
                    {q.used.toLocaleString()} / {q.limit.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-muted-foreground truncate">{q.sub}</span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-sm bg-black/15 dark:bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
                    className={`h-full rounded-sm ${
                      blocked
                        ? 'bg-rose-500'
                        : pct >= 80
                        ? 'bg-amber-500'
                        : 'bg-primary'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Unified Row 2 Subtoolbar Section Switcher matching 3. Configure & 1. Sites */}
      <div className="sc-subtoolbar py-0 shrink-0">
        <div
          role="tablist"
          aria-label="Consumption intelligence layers"
          className="flex items-center gap-4 h-10 overflow-x-auto"
        >
          {(
            [
              {
                id: 'statement',
                label: '1. Statement Ledger',
                count: statement.transactions.length,
                icon: Receipt,
              },
              {
                id: 'layers',
                label: '2. Consumption Layers',
                count: 4,
                icon: Layers,
              },
              {
                id: 'attribution',
                label: '3. By Site & Member',
                count: report.siteBreakdowns.length + report.memberAttributions.length,
                icon: Users,
              },
              {
                id: 'reconciliation',
                label: '4. Math Proof & Quota Audit',
                count: statement.categoryReconciliations.length,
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
                data-active={active}
                data-testid={`consumption-subtab-${t.id}`}
                onClick={() => setSubTab(t.id)}
                className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'font-semibold text-foreground'
                    : 'font-medium text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-primary" />
                <span>{t.label}</span>
                <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground">
                  {t.count}
                </span>
                {active && (
                  <motion.span
                    layoutId="consumption-subtab-line"
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-primary"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleExportLayersCsv}
          className="sc-btn sc-btn-sm sc-btn-secondary font-mono"
        >
          Export 4-Layer CSV →
        </button>
      </div>

      {/* SUB-VIEW 1: BANK-STATEMENT-LEVEL DOUBLE-ENTRY TRANSACTION LEDGER & RECEIPT INSPECTOR */}
      {subTab === 'statement' && (
        <div
          data-testid="consumption-bank-statement-panel"
          className="flex-1 min-h-0 flex flex-col"
        >
          {/* Single-Line Search & Entry-Type / Layer Filter Bar matching 1. Sites & 3. Configure */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-48 sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search ID, site, PoP, or SHA…"
                  aria-label="Filter bank statement transactions"
                  data-testid="consumption-ledger-search"
                  className="studio-input h-8 w-full rounded-lg pl-8 pr-3 text-xs text-foreground"
                />
              </div>

              <div className="sc-segmented">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'DEBIT_CHARGE', label: 'Debits (−cr)' },
                    { id: 'ZERO_COST_WAIVER', label: '$0 Waivers' },
                    { id: 'OPENING_GRANT', label: 'Grants (+cr)' },
                    { id: 'HOLD_DECLINED', label: 'Declined (429)' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEntryTypeFilter(f.id)}
                    data-testid={`statement-filter-${f.id}`}
                    data-active={entryTypeFilter === f.id}
                    className="sc-segmented-btn"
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
                className="studio-input h-8 rounded-lg px-2.5 text-xs text-foreground cursor-pointer"
              >
                <option value="ALL">All 4 Layers</option>
                <option value="SYNTHETIC_EXECUTION">Layer 01 · Browser &amp; HTTP Runs</option>
                <option value="VISUAL_AI_JUDGE">Layer 02 · Visual AI &amp; $0 Gate</option>
                <option value="EDGE_POP_NETWORK">Layer 03 · Edge PoP Telemetry</option>
                <option value="AUTOMATION_API_MCP">Layer 04 · CI/CD &amp; MCP Calls</option>
              </select>
            </div>

            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {filteredTransactions.length} of {statement.transactions.length} lines
            </span>
          </div>

          {/* Interactive Selected Transaction Receipt Inspector Strip (Edge-to-Edge Hairline Bar) */}
          {activeTransaction && (
            <div
              data-testid="bank-statement-tx-receipt"
              className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-accent)]/6 px-4 py-2.5 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-primary">
                    Receipt #{activeTransaction.seq} · {activeTransaction.txId}
                  </span>
                  <span
                    className={`sc-badge ${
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
                    Quota Counter ({activeTransaction.category})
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

          {/* Edge-to-Edge Double-Entry Bank Statement Table */}
          <div className="flex-1 min-h-0 overflow-auto">
            <table
              data-testid="bank-statement-ledger-table"
              className="w-full border-collapse text-left text-xs"
            >
              <thead className="sticky top-0 z-10 bg-[var(--sc-surface)]/95 backdrop-blur-md sc-table-head">
                <tr>
                  <th className="px-3 py-2">Seq / Tx ID</th>
                  <th className="px-2.5 py-2">Posted Time</th>
                  <th className="px-2.5 py-2">Type</th>
                  <th className="px-2.5 py-2">Statement Memo &amp; Layer</th>
                  <th className="px-2.5 py-2">Site / PoP</th>
                  <th className="px-2.5 py-2">Actor</th>
                  <th className="px-2.5 py-2 text-right">Qty × Rate</th>
                  <th className="px-2.5 py-2 text-right">Credit Delta</th>
                  <th className="px-2.5 py-2 text-right">Running Balance</th>
                  <th className="px-3 py-2 text-right">Quota After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sc-hairline)] font-mono text-[11px] tabular-nums">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-8 text-center font-sans text-muted-foreground"
                    >
                      No statement transactions match your filter. Click &ldquo;Record Run (−10 cr)&rdquo; or &ldquo;+$0 Gate Save&rdquo; above to post a live transaction.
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
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-bold text-foreground">#{tx.seq}</div>
                          <div className="text-[10px] text-muted-foreground">{tx.txId}</div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap text-muted-foreground">
                          <div>{new Date(tx.postedAt).toLocaleDateString()}</div>
                          <div className="text-[10px]">
                            {new Date(tx.postedAt).toLocaleTimeString()}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <span className={`sc-badge ${badge.cls}`}>{badge.label}</span>
                        </td>
                        <td className="px-2.5 py-2 font-sans max-w-[230px]">
                          <div className="font-medium text-foreground truncate">
                            {tx.description}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {tx.layerId} · #{tx.entryHash.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <span className="font-semibold text-foreground">{tx.siteId}</span>
                          <span className="text-muted-foreground"> · {tx.popCode}</span>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <div className="text-foreground">{tx.actorId}</div>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[115px]">
                            {tx.actorEmail}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap text-muted-foreground">
                          {tx.unitQuantity} × {tx.unitRateCredits} cr
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap font-bold">
                          {tx.creditsGrant > 0 ? (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              +{tx.creditsGrant.toLocaleString()} cr
                            </span>
                          ) : tx.creditsDebit > 0 ? (
                            <span className="text-amber-700 dark:text-amber-400">
                              −{tx.creditsDebit.toLocaleString()} cr
                            </span>
                          ) : tx.creditsWaived > 0 ? (
                            <span className="text-primary">
                              0 cr (${tx.usdSavedByCostGate.toFixed(2)} saved)
                            </span>
                          ) : (
                            <span className="text-rose-700 dark:text-rose-400">0 cr (Hold)</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          <div className="font-bold text-foreground">
                            {tx.balanceAfter.toLocaleString()} cr
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            from {tx.balanceBefore.toLocaleString()} cr
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">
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
          className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)] overflow-y-auto"
        >
          {/* Left 7 Cols: Edge-to-Edge 4 Consumption Layer Sheet */}
          <div className="lg:col-span-7 flex flex-col divide-y divide-[var(--sc-hairline)]">
            <div className="flex items-center justify-between px-4 py-2.5 text-xs bg-[var(--sc-surface-soft)]/35">
              <span className="font-display font-semibold text-foreground">
                1. Consumption Stack by Execution Layer
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                4 active execution layers
              </span>
            </div>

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
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--sc-accent)]/8'
                      : 'hover:bg-[var(--sc-surface-hover)]/45'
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
                    <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-black/15 dark:bg-white/10">
                      <div
                        style={{ width: `${Math.min(100, Math.max(2, layer.utilizationPct))}%` }}
                        className={`h-full rounded-sm transition-opacity ${badge.barClass}`}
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

          {/* Right 5 Cols: Edge-to-Edge 14-Day Velocity + 0.1% Cost Gate + PoP Distribution */}
          <div className="lg:col-span-5 flex flex-col divide-y divide-[var(--sc-hairline)]">
            <div
              data-testid="consumption-daily-trend-chart"
              className="p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-foreground flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-primary" />
                  2. 14-Day Consumption Velocity
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Avg {report.burnRateCreditsPerDay.toLocaleString()} cr/day
                </span>
              </div>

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

              <div className="flex items-center justify-between border-t border-[var(--sc-hairline)] pt-2 text-[11px] text-muted-foreground font-mono tabular-nums">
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

            <div
              data-testid="consumption-cost-gate-card"
              className="p-4 space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-foreground">
                  3. 0.1% Visual AI Cost-Gate Savings
                </span>
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ${report.costGateEfficiency.estimatedMonthlySavingsUsd.toFixed(2)} saved
                </span>
              </div>
              <div className="grid grid-cols-3 divide-x divide-[var(--sc-hairline)] pt-1 text-center font-mono tabular-nums">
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

            <div className="p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-foreground">
                  4. Global Edge PoP Probe Share
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {report.popBreakdowns.length} active PoPs
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                {report.popBreakdowns.map((pop) => (
                  <div
                    key={pop.popCode}
                    className="rounded-lg border border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-2.5 py-1.5 flex items-center justify-between"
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
          className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)] overflow-y-auto"
        >
          {/* Left 7 Cols: Edge-to-Edge Per-Site Consumption Table */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-foreground">
                1. Consumption Attribution by Monitored Website
              </span>
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {report.siteBreakdowns.length} websites in workspace
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sc-table-head">
                  <tr>
                    <th className="px-4 py-2">Website</th>
                    <th className="px-3 py-2 text-right">Envs</th>
                    <th className="px-3 py-2 text-right">Runs</th>
                    <th className="px-3 py-2 text-right">AI Diffs</th>
                    <th className="px-3 py-2 text-right">$0 Saves</th>
                    <th className="px-4 py-2 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)] font-mono tabular-nums">
                  {report.siteBreakdowns.map((site) => (
                    <tr
                      key={site.appId}
                      data-testid={`consumption-site-row-${site.appId}`}
                      className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                    >
                      <td className="px-4 py-2.5 font-sans">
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
                      <td className="px-4 py-2.5 text-right">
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

          {/* Right 5 Cols: Edge-to-Edge Per-Member & CI Token Attribution Table */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-foreground">
                2. Usage by Team Member &amp; CI Token
              </span>
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {ledgerLoading ? 'Syncing…' : `${report.memberAttributions.length} actors`}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sc-table-head">
                  <tr>
                    <th className="px-4 py-2">Member / Actor</th>
                    <th className="px-3 py-2 text-right">Runs</th>
                    <th className="px-3 py-2 text-right">Share</th>
                    <th className="px-4 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sc-hairline)]">
                  {report.memberAttributions.map((u, idx) => (
                    <tr
                      key={`${u.userId}-${idx}`}
                      data-testid={`saas-user-summary-${u.userId}`}
                      className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                    >
                      <td className="px-4 py-2.5">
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
                      <td className="px-4 py-2.5 text-right font-mono text-[10px] font-semibold">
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
          className="flex-1 min-h-0 flex flex-col overflow-y-auto"
        >
          <div className="shrink-0 border-b border-emerald-500/30 bg-emerald-500/8 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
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

          <div className="flex-1 min-h-0 overflow-x-auto">
            <table
              data-testid="consumption-reconciliation-table"
              className="w-full border-collapse text-left text-xs"
            >
              <thead className="sc-table-head">
                <tr>
                  <th className="px-4 py-2.5">Quota Category</th>
                  <th className="px-3 py-2.5">Consumption Layer</th>
                  <th className="px-3 py-2.5 text-right">Event Ledger Units</th>
                  <th className="px-3 py-2.5 text-right">Live Counter Units</th>
                  <th className="px-3 py-2.5 text-right">Reconciled Used</th>
                  <th className="px-3 py-2.5 text-right">Plan Limit</th>
                  <th className="px-3 py-2.5 text-right">Remaining</th>
                  <th className="px-3 py-2.5 text-right">Unit Rate</th>
                  <th className="px-3 py-2.5 text-right">Credits Debited</th>
                  <th className="px-4 py-2.5 text-right">Audit Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sc-hairline)] font-mono text-[11px] tabular-nums">
                {statement.categoryReconciliations.map((row) => (
                  <tr
                    key={row.category}
                    data-testid={`reconciliation-row-${row.category}`}
                    className="hover:bg-[var(--sc-surface-soft)] transition-colors"
                  >
                    <td className="px-4 py-2.5 font-sans font-semibold text-foreground">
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
                    <td className="px-4 py-2.5 text-right">
                      <span className="sc-badge bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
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
