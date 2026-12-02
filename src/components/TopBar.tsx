import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  Check,
  Command,
  GitCompareArrows,
  Globe,
  History,
  Loader2,
  Moon,
  Play,
  Search,
  SlidersHorizontal,
  Sun,
  Terminal,
} from 'lucide-react';
import { motion } from 'motion/react';
import { OverallVerdict } from '../engine/types';
import { PropertyGateSummary, WorkbenchViewMode } from '../engine/workbenchModel';

export interface TopBarProps {
  viewMode: WorkbenchViewMode;
  onSelectView: (mode: WorkbenchViewMode) => void;
  onRunLiveGate: () => void;
  isRunningGate: boolean;
  runningProgressText?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  activeAppId?: string;
  propertySummaries?: PropertyGateSummary[];
  onSelectProperty?: (appId: string) => void;
  propertySwitcherOpen?: boolean;
  onSetPropertySwitcherOpen?: (open: boolean) => void;
  onOpenManageProperties?: () => void;
  onOpenCommandPalette?: () => void;
  activeOrgName?: string;
  activeOrgSlug?: string;
  activeUserHandle?: string;
  activeUserEmail?: string;
  activeOrgRole?: string;
  activeOrgPlanTier?: string;
  dailyRunsUsed?: number;
  dailyRunsLimit?: number;
  monthlyAiUsed?: number;
  monthlyAiLimit?: number;
  onOpenSaaSConsole?: () => void;
  onOpenConsumptionLayers?: () => void;
  onOpenRunHistory?: () => void;
}

const NAV_ITEMS: Array<{
  id: WorkbenchViewMode;
  step: string;
  label: string;
  tooltip: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'synthetics',
    step: '1',
    label: 'Sites',
    tooltip: '1. Sites — All Monitored Properties & Release Status',
    icon: Globe,
  },
  {
    id: 'workbench',
    step: '2',
    label: 'Compare',
    tooltip: '2. Compare — Any 2 Environments (Env A vs Env B) Diff Gate',
    icon: GitCompareArrows,
  },
  {
    id: 'config',
    step: '3',
    label: 'Settings',
    tooltip: '3. Configure — Checks, Environments & Accepted Rules',
    icon: SlidersHorizontal,
  },
  {
    id: 'studio',
    step: '4',
    label: 'Developer',
    tooltip: '4. Automate — CI/CD REST API & MCP Agent Tools',
    icon: Terminal,
  },
  {
    id: 'about',
    step: '5',
    label: 'About',
    tooltip: '5. About — Interactive Architecture Slides & User Journeys',
    icon: BookOpen,
  },
];

function verdictColor(verdict: OverallVerdict): string {
  if (verdict === 'NO-GO') return 'text-rose-700 dark:text-rose-400';
  if (verdict === 'REVIEW') return 'text-amber-700 dark:text-amber-400';
  if (verdict === 'GO') return 'text-emerald-700 dark:text-emerald-400';
  return 'text-muted-foreground';
}

function verdictDotColor(verdict?: OverallVerdict): string {
  if (verdict === 'NO-GO') return 'bg-rose-500';
  if (verdict === 'REVIEW') return 'bg-amber-500';
  if (verdict === 'GO') return 'bg-emerald-500';
  return 'bg-muted-foreground';
}

export const TopBar: React.FC<TopBarProps> = ({
  viewMode,
  onSelectView,
  onRunLiveGate,
  isRunningGate,
  runningProgressText,
  theme = 'light',
  onToggleTheme,
  activeAppId,
  propertySummaries = [],
  onSelectProperty,
  propertySwitcherOpen,
  onSetPropertySwitcherOpen,
  onOpenManageProperties,
  onOpenCommandPalette,
  activeOrgName,
  activeOrgSlug,
  activeUserHandle,
  activeUserEmail,
  activeOrgRole,
  activeOrgPlanTier = 'PRO',
  dailyRunsUsed = 0,
  dailyRunsLimit = 100,
  monthlyAiUsed = 0,
  monthlyAiLimit = 300,
  onOpenSaaSConsole,
  onOpenConsumptionLayers,
  onOpenRunHistory,
}) => {
  const runUtilPct =
    dailyRunsLimit > 0 ? Math.min(100, Math.round((dailyRunsUsed / dailyRunsLimit) * 100)) : 0;
  const aiUtilPct =
    monthlyAiLimit > 0 ? Math.min(100, Math.round((monthlyAiUsed / monthlyAiLimit) * 100)) : 0;
  const peakUtilPct = Math.max(runUtilPct, aiUtilPct);
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [suppressedTooltipId, setSuppressedTooltipId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isOpen =
    typeof propertySwitcherOpen === 'boolean' ? propertySwitcherOpen : internalOpen;

  const setOpen = (next: boolean) => {
    if (onSetPropertySwitcherOpen) onSetPropertySwitcherOpen(next);
    else setInternalOpen(next);
  };

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const t = setTimeout(() => searchInputRef.current?.focus(), 15);
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const filteredProps = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return propertySummaries;
    return propertySummaries.filter(
      (p) =>
        p.appId.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.canonicalHost.toLowerCase().includes(q)
    );
  }, [propertySummaries, query]);

  const activePropSummary = propertySummaries.find((p) => p.appId === activeAppId);

  return (
    <aside
      aria-label="Application navigation rail"
      className="sticky top-0 z-30 flex h-12 w-full shrink-0 items-center justify-between gap-1 overflow-x-auto md:overflow-x-visible border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)]/80 backdrop-blur-xl px-2 md:h-screen md:w-16 md:flex-col md:border-b-0 md:border-r md:px-0 md:py-3.5"
    >
      {/* Top Group: Brand Mark, Active Site Switcher Icon, and Borderless Primary Navigation */}
      <div className="flex items-center gap-1 shrink-0 md:flex-col md:gap-2.5" ref={containerRef}>
        <div className="relative group">
          <button
            type="button"
            onClick={() => onSelectView('synthetics')}
            data-testid="topbar-brand-home"
            aria-label="Synthetic Release Gate Home"
            title="Synthetic Release Gate"
            className="inline-flex h-8 w-8 md:h-10 md:w-10 items-center justify-center rounded-xl md:rounded-2xl text-primary hover:bg-[var(--sc-surface-soft)] transition-colors cursor-pointer"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-primary shrink-0"
            >
              <path d="M4 5H10V19H4V5Z" stroke="currentColor" strokeWidth="2.2" />
              <path d="M14 5H20V19H14V5Z" stroke="currentColor" strokeWidth="2.2" />
              <path
                d="M10 12H14"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="square"
              />
            </svg>
          </button>
          <span
            role="tooltip"
            className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-semibold text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
          >
            Synthetic Release Gate
          </span>
        </div>

        {/* Active Site Switcher Trigger (Soft Tonal Badge + Verdict Dot) */}
        {activeAppId && onSelectProperty && (
          <div className="relative group">
            <button
              type="button"
              onClick={() => setOpen(!isOpen)}
              data-testid="property-switcher-trigger"
              aria-expanded={isOpen}
              aria-label={`Active site ${activeAppId}. Click to switch site`}
              title={`Active site: ${activeAppId} (Press / to switch)`}
              className={`relative inline-flex h-8 w-8 md:h-10 md:w-10 items-center justify-center rounded-xl md:rounded-2xl font-mono text-[9px] md:text-[10px] font-bold uppercase tracking-tight transition-colors cursor-pointer ${
                isOpen
                  ? 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)]'
                  : 'bg-[var(--sc-surface-soft)] text-foreground hover:bg-[var(--sc-surface-hover)]'
              }`}
            >
              <span className="truncate max-w-[30px]">
                {activeAppId.slice(0, 3)}
              </span>
              {activePropSummary && (
                <span
                  aria-hidden="true"
                  className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--sc-surface)] ${verdictDotColor(
                    activePropSummary.verdict
                  )}`}
                />
              )}
            </button>

            {!isOpen && (
              <span
                role="tooltip"
                className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
              >
                Site: <span className="font-mono font-semibold">{activeAppId}</span>{' '}
                <span className="text-muted-foreground">({activePropSummary?.verdict || 'Switch /'})</span>
              </span>
            )}

            {isOpen && (
              <div
                data-testid="property-switcher-popover"
                className="studio-glass absolute left-0 top-12 md:left-full md:top-0 md:ml-3 z-50 w-80 sm:w-96 rounded-2xl overflow-hidden"
              >
                <div className="border-b border-[var(--sc-hairline)] p-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && filteredProps[0]) {
                          e.preventDefault();
                          onSelectProperty(filteredProps[0].appId);
                          setOpen(false);
                        }
                      }}
                      placeholder="Filter properties by ID, name, or host…"
                      aria-label="Search properties"
                      data-testid="property-switcher-search"
                      className="studio-input h-8.5 w-full rounded-xl pl-8.5 pr-3 text-xs text-foreground placeholder:text-muted-foreground"
                    />
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--sc-hairline)] p-1.5">
                  {filteredProps.map((item) => {
                    const active = item.appId === activeAppId;
                    return (
                      <button
                        key={item.appId}
                        type="button"
                        onClick={() => {
                          onSelectProperty(item.appId);
                          setOpen(false);
                        }}
                        data-testid={`switcher-prop-${item.appId}`}
                        className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--sc-accent)]/12 text-foreground'
                            : 'hover:bg-[var(--sc-surface-soft)] text-foreground'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono font-semibold ${
                                active ? 'text-primary' : 'text-foreground'
                              }`}
                            >
                              {item.appId}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                            <span className="text-[11px] text-muted-foreground truncate">
                              {item.canonicalHost}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {item.name}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${verdictColor(
                            item.verdict
                          )}`}
                        >
                          {item.verdict}
                        </span>
                      </button>
                    );
                  })}

                  {filteredProps.length === 0 && (
                    <div className="px-3 py-5 text-center text-xs text-muted-foreground">
                      No properties match "{query}"
                    </div>
                  )}
                </div>

                {onOpenManageProperties && (
                  <div className="border-t border-[var(--sc-hairline)] px-3.5 py-2.5 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      {propertySummaries.length} properties configured
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenManageProperties();
                      }}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Manage Properties →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="hidden md:block h-px w-7 bg-[var(--sc-hairline)] my-0.5" aria-hidden="true" />

        {/* Primary Icon Navigation with Spring Pill Indicator */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-0.5 md:flex-col md:gap-1.5"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              viewMode === item.id || (item.id === 'studio' && viewMode === 'vscode');
            const isTooltipSuppressed = suppressedTooltipId === item.id;
            return (
              <div
                key={item.id}
                className="relative group"
                onMouseLeave={() => {
                  if (suppressedTooltipId === item.id) {
                    setSuppressedTooltipId(null);
                  }
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    setSuppressedTooltipId(item.id);
                    e.currentTarget.blur();
                    onSelectView(item.id);
                  }}
                  data-testid={`nav-${item.id}`}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  title={item.tooltip}
                  className={`relative inline-flex h-8 w-8 md:h-10 md:w-10 items-center justify-center rounded-xl md:rounded-2xl transition-colors cursor-pointer ${
                    active
                      ? 'text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-[var(--sc-surface-soft)] hover:text-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="rail-active-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-2xl bg-[var(--sc-accent)]/14"
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4 shrink-0" />
                  {item.id === 'workbench' && isRunningGate && (
                    <span
                      data-testid="nav-workbench-running-dot"
                      aria-hidden="true"
                      className="absolute top-1 right-1 z-20 flex h-2 w-2"
                    >
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className="relative z-10 absolute right-1 bottom-1 font-mono text-[8px] font-bold leading-none opacity-65"
                  >
                    {item.step}
                  </span>
                </button>
                {!isTooltipSuppressed && (
                  <span
                    role="tooltip"
                    className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
                  >
                    {item.tooltip}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Bottom Group: Floating Run Gate CTA, Quick Jump, Theme Toggle, Workspace Pill */}
      <div className="flex items-center gap-1 shrink-0 md:flex-col md:gap-2">
        <div className="relative group">
          <button
            type="button"
            onClick={() => {
              onSelectView('workbench');
              if (!isRunningGate) {
                onRunLiveGate();
              }
            }}
            data-testid="run-live-gate-cta"
            aria-label={
              isRunningGate && runningProgressText ? runningProgressText : 'Run Check'
            }
            title={
              isRunningGate && runningProgressText
                ? `${runningProgressText} — Click to view live Compare window`
                : 'Run Check: Test Staging vs Production and open Compare window'
            }
            className="inline-flex h-8 w-8 md:h-10 md:w-10 items-center justify-center rounded-full bg-primary text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer shadow-[0_6px_18px_-4px_rgba(37,99,235,0.55)]"
          >
            {isRunningGate ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
            )}
          </button>
          <span
            role="tooltip"
            className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-semibold text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
          >
            {isRunningGate && runningProgressText
              ? `${runningProgressText} (View live window)`
              : `Run Check (${activeAppId || 'active site'})`}
          </span>
        </div>

        {onOpenRunHistory && (
          <div className="relative group">
            <button
              type="button"
              onClick={onOpenRunHistory}
              data-testid="topbar-open-run-history"
              aria-label="Open Previous Runs & Comparisons History"
              title="Previous Runs & Comparisons History"
              className="inline-flex h-8 w-8 md:h-9.5 md:w-9.5 items-center justify-center rounded-xl md:rounded-2xl text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] transition-colors cursor-pointer"
            >
              <History className="h-4 w-4 text-primary" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
            >
              Previous Runs &amp; Comparisons
            </span>
          </div>
        )}

        {onOpenCommandPalette && (
          <div className="relative group">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              data-testid="topbar-command-palette"
              aria-label="Open command palette"
              title="Command Palette (⌘K)"
              className="inline-flex h-8 w-8 md:h-9.5 md:w-9.5 items-center justify-center rounded-xl md:rounded-2xl text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] transition-colors cursor-pointer"
            >
              <Command className="h-4 w-4" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
            >
              Quick Jump <kbd className="ml-1 font-mono text-[10px] text-muted-foreground">⌘K</kbd>
            </span>
          </div>
        )}

        {onToggleTheme && (
          <div className="relative group">
            <button
              type="button"
              onClick={onToggleTheme}
              data-testid="topbar-theme-toggle"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme (T)`}
              className="inline-flex h-8 w-8 md:h-9.5 md:w-9.5 items-center justify-center rounded-xl md:rounded-2xl text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-soft)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <span
              role="tooltip"
              className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-1.5 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
            >
              {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}{' '}
              <kbd className="ml-1 font-mono text-[10px] text-muted-foreground">T</kbd>
            </span>
          </div>
        )}

        {onOpenConsumptionLayers && (
          <div className="relative group">
            <button
              type="button"
              onClick={onOpenConsumptionLayers}
              data-testid="topbar-consumption-trigger"
              aria-label={`Workspace Usage & Consumption Layers (${peakUtilPct}% of ${activeOrgPlanTier} limit)`}
              title={`Usage & Consumption Layers · ${dailyRunsUsed}/${dailyRunsLimit} Daily Runs (${peakUtilPct}%)`}
              className={`relative inline-flex h-8 w-8 md:h-9.5 md:w-9.5 flex-col items-center justify-center rounded-xl md:rounded-2xl font-mono transition-colors cursor-pointer ${
                peakUtilPct >= 100
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                  : peakUtilPct >= 75
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'bg-[var(--sc-surface-soft)] text-foreground hover:bg-[var(--sc-surface-hover)]'
              }`}
            >
              <span className="text-[9px] font-bold leading-none tabular-nums">
                {peakUtilPct}%
              </span>
              <span className="mt-1 h-1 w-5 overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
                <span
                  style={{ width: `${Math.max(12, peakUtilPct)}%` }}
                  className={`block h-full rounded-full ${
                    peakUtilPct >= 100
                      ? 'bg-rose-500'
                      : peakUtilPct >= 75
                      ? 'bg-amber-500'
                      : 'bg-primary'
                  }`}
                />
              </span>
            </button>
            <span
              role="tooltip"
              className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-2 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
            >
              <div className="font-semibold text-foreground">
                Usage &amp; Consumption Layers ({activeOrgPlanTier})
              </div>
              <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                Runs: {dailyRunsUsed}/{dailyRunsLimit} · Visual AI: {monthlyAiUsed}/{monthlyAiLimit}
              </div>
            </span>
          </div>
        )}

        {onOpenSaaSConsole && (
          <div className="relative group">
            <button
              type="button"
              onClick={onOpenSaaSConsole}
              data-testid="topbar-saas-org-trigger"
              aria-label={`SaaS Organization ${activeOrgName || 'Global Edge'} and User ${
                activeUserHandle || 'satish-admin'
              }`}
              title={`Org: ${activeOrgName || 'Global Edge'} · User: ${
                activeUserHandle || 'satish-admin'
              } (${activeOrgRole || 'OWNER'})`}
              className="relative inline-flex h-8 w-8 md:h-10 md:w-10 flex-col items-center justify-center rounded-xl md:rounded-2xl bg-[var(--sc-accent)]/12 text-primary hover:bg-[var(--sc-accent)]/20 transition-colors cursor-pointer"
            >
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono text-[8px] font-bold uppercase leading-none mt-0.5 truncate max-w-[32px]">
                {(activeOrgSlug || 'ORG').slice(0, 3)}
              </span>
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--sc-surface)]"
              />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none hidden md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-xl studio-glass px-3 py-2 text-xs font-medium text-popover-foreground opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-50"
            >
              <div className="font-semibold text-foreground">
                {activeOrgName || 'Global Edge Production Org'}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                ID: {activeUserHandle || 'satish-admin'} · {activeOrgRole || 'OWNER'} ·{' '}
                {activeUserEmail || 'satishkumardhule@gmail.com'}
              </div>
            </span>
          </div>
        )}
      </div>
    </aside>
  );
};
