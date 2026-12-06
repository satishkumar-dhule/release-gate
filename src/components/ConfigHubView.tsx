import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Copy,
  GitCompareArrows,
  Globe,
  Play,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { AcceptedRule, AppConfig } from '../engine/types';
import { TestCaseDefinition } from '../config/template.config';
import { SetupView } from './SetupView';
import { PoliciesView } from './PoliciesView';

export type ConfigHubSection = 'suite' | 'policies';
type FlatConfigTab = 'checks' | 'envs' | 'policies';

export interface ConfigHubViewProps {
  initialSection?: ConfigHubSection;
  initialSetupTab?: 'suite' | 'envs';
  apps: AppConfig[];
  activeAppId: string;
  suitesByAppId: Record<string, TestCaseDefinition[]>;
  onSelectApp: (appId: string) => void;
  onCreateProperty: (app: AppConfig) => void;
  onCloneProperty?: (sourceAppId: string) => void;
  onSaveProperty: (app: AppConfig) => void;
  onDeleteProperty: (appId: string) => void;
  onRestoreDefaultProperties?: () => void;
  onSaveSuite: (appId: string, suite: TestCaseDefinition[]) => void;
  onOpenSynthetics: () => void;
  onOpenCompare?: (appId?: string) => void;
  onRunLiveGate?: (appId: string) => void;
  onInspectCheckInWorkbench?: (appId: string, testId: string) => void;
  onCompareEnvironmentInWorkbench?: (appId: string, envId: string) => void;
  // Policies props
  acceptedRules: AcceptedRule[];
  acceptedCookies: string[];
  acceptedVisualTests: string[];
  acceptedVisualParams?: Record<string, string[]>;
  ignoreAcceptedDiffs: boolean;
  onToggleIgnoreAccepted: () => void;
  onToggleRuleEnabled: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onCloneRule?: (id: string) => void;
  onAddHeaderRule: (field: string, note?: string) => void;
  onAddCookiePolicy: (name: string) => void;
  onRemoveCookiePolicy: (name: string) => void;
  onRemoveVisualPolicy: (testId: string) => void;
  onRemoveVisualParamPolicy?: (testId: string, paramId: string) => void;
  onResetPolicies: () => void;
}

export const ConfigHubView: React.FC<ConfigHubViewProps> = ({
  initialSection = 'suite',
  initialSetupTab = 'suite',
  apps,
  activeAppId,
  suitesByAppId,
  onSelectApp,
  onCreateProperty,
  onCloneProperty,
  onSaveProperty,
  onDeleteProperty,
  onRestoreDefaultProperties,
  onSaveSuite,
  onOpenSynthetics,
  onOpenCompare,
  onRunLiveGate,
  onInspectCheckInWorkbench,
  onCompareEnvironmentInWorkbench,
  acceptedRules,
  acceptedCookies,
  acceptedVisualTests,
  acceptedVisualParams = {},
  ignoreAcceptedDiffs,
  onToggleIgnoreAccepted,
  onToggleRuleEnabled,
  onDeleteRule,
  onCloneRule,
  onAddHeaderRule,
  onAddCookiePolicy,
  onRemoveCookiePolicy,
  onRemoveVisualPolicy,
  onRemoveVisualParamPolicy,
  onResetPolicies,
}) => {
  const resolveInitialTab = (): FlatConfigTab => {
    if (initialSection === 'policies') return 'policies';
    return initialSetupTab === 'envs' ? 'envs' : 'checks';
  };

  const [activeTab, setActiveTab] = useState<FlatConfigTab>(resolveInitialTab);

  useEffect(() => {
    if (initialSection === 'policies') {
      setActiveTab('policies');
    } else if (initialSetupTab === 'envs') {
      setActiveTab('envs');
    } else {
      setActiveTab('checks');
    }
  }, [initialSection, initialSetupTab]);

  const activeProp = apps.find((a) => a.id === activeAppId) || apps[0];
  const activeChecksCount = (suitesByAppId[activeAppId] || []).length;
  const activeEnvsCount = activeProp?.envs.length || 0;

  const enabledRulesCount = acceptedRules.filter((r) => r.enabled).length;
  const acceptedVisualParamCount = Object.values(acceptedVisualParams).reduce(
    (sum, ids) => sum + (Array.isArray(ids) ? ids.length : 0),
    0
  );
  const totalVisualWaivers = acceptedVisualTests.length + acceptedVisualParamCount;
  const totalPolicies = enabledRulesCount + acceptedCookies.length + totalVisualWaivers;

  return (
    <div
      data-testid="config-hub-view"
      className="flex flex-col flex-1 min-w-0 min-h-0 lg:h-screen lg:overflow-hidden bg-background"
    >
      {/* Unified Row 1 Toolbar matching 1. Sites & 2. Compare */}
      <div className="sc-toolbar">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="font-display text-sm font-bold tracking-tight text-foreground whitespace-nowrap">
              3. Configure
            </h1>
            {activeProp && (
              <span className="font-mono text-xs font-semibold text-primary">
                {activeProp.id}
              </span>
            )}
          </div>

          {activeProp && (
            <>
              <span className="hidden sm:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-foreground truncate max-w-[220px]">
                {activeProp.name}
              </span>
            </>
          )}

          <span className="hidden md:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">
            ·
          </span>
          <span className="hidden md:inline font-mono text-[11px] text-muted-foreground tabular-nums">
            {apps.length} {apps.length === 1 ? 'site' : 'sites'} · {activeChecksCount} checks ·{' '}
            {activeEnvsCount} envs · {totalPolicies} rules
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onCloneProperty && activeProp && (
            <button
              type="button"
              onClick={() => onCloneProperty(activeProp.id)}
              data-testid="setup-clone-property"
              title={`Clone ${activeProp.id} with all environments and checks`}
              className="sc-btn sc-btn-secondary"
            >
              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Clone Site</span>
            </button>
          )}

          {onRunLiveGate && activeProp && (
            <button
              type="button"
              onClick={() => onRunLiveGate(activeProp.id)}
              data-testid="setup-run-live-gate"
              title={`Run live gate check for ${activeProp.id} and switch to 2. Compare`}
              className="sc-btn sc-btn-primary"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Run Check →</span>
            </button>
          )}

          {onOpenCompare && (
            <button
              type="button"
              onClick={() => onOpenCompare(activeAppId)}
              data-testid="setup-open-compare"
              className="sc-btn sc-btn-accent"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              <span>2. Compare</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSynthetics}
            data-testid="config-open-sites"
            className="sc-btn sc-btn-secondary"
          >
            <Globe className="h-3.5 w-3.5 text-muted-foreground" />
            <span>1. Sites</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Unified Row 2 Subtoolbar Section Switcher */}
      <div className="sc-subtoolbar py-0">
        <div
          role="tablist"
          aria-label="Configuration sections"
          className="flex items-center gap-5 h-10"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'checks'}
            data-testid="config-tab-suite"
            onClick={() => setActiveTab('checks')}
            className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activeTab === 'checks'
                ? 'font-semibold text-foreground'
                : 'font-medium text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sliders className="h-3.5 w-3.5 text-primary" />
            <span>1. Checks</span>
            <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground">
              {activeChecksCount}
            </span>
            {activeTab === 'checks' && (
              <motion.span
                layoutId="config-tab-line"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-primary"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'envs'}
            data-testid="setup-tab-envs"
            onClick={() => setActiveTab('envs')}
            className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activeTab === 'envs'
                ? 'font-semibold text-foreground'
                : 'font-medium text-muted-foreground hover:text-foreground'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-primary" />
            <span>2. Environments</span>
            <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground">
              {activeEnvsCount}
            </span>
            {activeTab === 'envs' && (
              <motion.span
                layoutId="config-tab-line"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-primary"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'policies'}
            data-testid="config-tab-policies"
            onClick={() => setActiveTab('policies')}
            className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activeTab === 'policies'
                ? 'font-semibold text-foreground'
                : 'font-medium text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            <span>3. Ignored Changes</span>
            <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground">
              {totalPolicies}
            </span>
            {activeTab === 'policies' && (
              <motion.span
                layoutId="config-tab-line"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-primary"
              />
            )}
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          <span>Active Site:</span>
          <span className="font-semibold text-primary">{activeAppId}</span>
          {activeProp?.envs?.[0]?.hostMap &&
            Object.keys(activeProp.envs[0].hostMap)[0] && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-muted-foreground">
                  https://{Object.keys(activeProp.envs[0].hostMap)[0]}
                </span>
              </>
            )}
        </div>
      </div>

      {/* Hallmark Cobalt 4-Cell Ruled Architectural Ledger Strip */}
      <div
        data-testid="config-architectural-ledger-strip"
        className="shrink-0 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sc-hairline)] border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)] font-mono text-xs tabular-nums"
      >
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            01. Active Property
          </div>
          <div className="font-display text-sm font-bold text-foreground truncate">
            {activeProp ? `${activeProp.id} · ${activeProp.name}` : activeAppId}
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            02. Synthetic Checks
          </div>
          <div className="font-display text-sm font-bold text-primary">
            {activeChecksCount} monitored routes
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            03. Edge Environments
          </div>
          <div className="font-display text-sm font-bold text-foreground">
            {activeEnvsCount} hostMap targets
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            04. Cost-Gate &amp; Waivers
          </div>
          <div className="font-display text-sm font-bold text-emerald-700 dark:text-emerald-400">
            {totalPolicies} active ({ignoreAcceptedDiffs ? 'ENFORCED' : 'PAUSED'})
          </div>
        </div>
      </div>

      {activeTab === 'policies' ? (
        <PoliciesView
          acceptedRules={acceptedRules}
          acceptedCookies={acceptedCookies}
          acceptedVisualTests={acceptedVisualTests}
          acceptedVisualParams={acceptedVisualParams}
          ignoreAcceptedDiffs={ignoreAcceptedDiffs}
          onToggleIgnoreAccepted={onToggleIgnoreAccepted}
          onToggleRuleEnabled={onToggleRuleEnabled}
          onDeleteRule={onDeleteRule}
          onCloneRule={onCloneRule}
          onAddHeaderRule={onAddHeaderRule}
          onAddCookiePolicy={onAddCookiePolicy}
          onRemoveCookiePolicy={onRemoveCookiePolicy}
          onRemoveVisualPolicy={onRemoveVisualPolicy}
          onRemoveVisualParamPolicy={onRemoveVisualParamPolicy}
          onResetPolicies={onResetPolicies}
          onOpenCompare={onOpenCompare ? () => onOpenCompare(activeAppId) : undefined}
        />
      ) : (
        <SetupView
          apps={apps}
          activeAppId={activeAppId}
          suitesByAppId={suitesByAppId}
          initialTab={activeTab === 'envs' ? 'envs' : 'suite'}
          controlledTab={activeTab === 'envs' ? 'envs' : 'suite'}
          hideInnerTabs
          onSelectApp={onSelectApp}
          onCreateProperty={onCreateProperty}
          onCloneProperty={onCloneProperty}
          onSaveProperty={onSaveProperty}
          onDeleteProperty={onDeleteProperty}
          onRestoreDefaultProperties={onRestoreDefaultProperties}
          onSaveSuite={onSaveSuite}
          onOpenSynthetics={onOpenSynthetics}
          onOpenCompare={onOpenCompare}
          onRunLiveGate={onRunLiveGate}
          onInspectCheckInWorkbench={onInspectCheckInWorkbench}
          onCompareEnvironmentInWorkbench={onCompareEnvironmentInWorkbench}
        />
      )}
    </div>
  );
};
