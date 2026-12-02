import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Copy, Download, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { AcceptedRule } from '../engine/types';

export interface PoliciesViewProps {
  acceptedRules: AcceptedRule[];
  acceptedCookies: string[];
  acceptedVisualTests: string[];
  acceptedVisualParams?: Record<string, string[]>;
  ignoreAcceptedDiffs: boolean;
  onToggleIgnoreAccepted: () => void;
  onToggleRuleEnabled: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
  onCloneRule?: (ruleId: string) => void;
  onAddHeaderRule?: (field: string, note?: string) => void;
  onAddCookiePolicy: (cookieName: string) => void;
  onRemoveCookiePolicy: (cookieName: string) => void;
  onRemoveVisualPolicy: (testId: string) => void;
  onRemoveVisualParamPolicy?: (testId: string, paramId: string) => void;
  onResetPolicies: () => void;
  onOpenCompare?: () => void;
}

export const PoliciesView: React.FC<PoliciesViewProps> = ({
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
  onOpenCompare,
}) => {
  const [newCookie, setNewCookie] = useState('');
  const [newHeaderField, setNewHeaderField] = useState('');
  const [newHeaderNote, setNewHeaderNote] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'paused'>('all');

  const handleAddCookie = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCookie.trim();
    if (!cleaned) return;
    onAddCookiePolicy(cleaned);
    setNewCookie('');
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const field = newHeaderField.trim();
    if (!field || !onAddHeaderRule) return;
    onAddHeaderRule(field, newHeaderNote.trim() || undefined);
    setNewHeaderField('');
    setNewHeaderNote('');
  };

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return acceptedRules.filter((rule) => {
      if (statusFilter === 'enabled' && !rule.enabled) return false;
      if (statusFilter === 'paused' && rule.enabled) return false;
      if (q) {
        const hay = `${rule.kind} ${rule.comparisonId} ${rule.testId || ''} ${rule.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [acceptedRules, searchQuery, statusFilter]);

  const filteredCookies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return acceptedCookies;
    return acceptedCookies.filter((c) => c.toLowerCase().includes(q));
  }, [acceptedCookies, searchQuery]);

  const filteredVisual = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return acceptedVisualTests;
    return acceptedVisualTests.filter((id) => id.toLowerCase().includes(q));
  }, [acceptedVisualTests, searchQuery]);

  const filteredVisualParams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const entries: Array<{ testId: string; paramId: string }> = [];
    for (const [testId, paramIds] of Object.entries(acceptedVisualParams)) {
      for (const paramId of paramIds || []) {
        if (
          !q ||
          testId.toLowerCase().includes(q) ||
          paramId.toLowerCase().includes(q)
        ) {
          entries.push({ testId, paramId });
        }
      }
    }
    return entries;
  }, [acceptedVisualParams, searchQuery]);

  const handleExportPolicies = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      ignoreAcceptedDiffs,
      acceptedRules,
      acceptedCookies,
      acceptedVisualTests,
      acceptedVisualParams,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `release-gate-policies-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col px-4 sm:px-5 py-3.5 gap-3 lg:overflow-hidden">
      {/* Open Single-Row Policy Toolbar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="relative w-52 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.25 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ignored items…"
              aria-label="Search policies"
              className="studio-input h-8 w-full rounded-full pl-8.5 pr-7 text-xs text-foreground placeholder:text-muted-foreground"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear policy search"
                className="absolute right-2.5 top-2.25 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex h-8 items-center rounded-full bg-[var(--sc-surface-soft)] p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'enabled', label: 'Active' },
                { id: 'paused', label: 'Paused' },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`relative h-7 rounded-full px-3 font-medium cursor-pointer transition-colors ${
                    active
                      ? 'text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="policy-status-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-primary shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={ignoreAcceptedDiffs}
            onClick={onToggleIgnoreAccepted}
            className="inline-flex h-8 items-center gap-2 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3.5 text-xs font-medium text-foreground cursor-pointer transition-colors"
          >
            <span
              className={`inline-block h-3.5 w-6 rounded-full relative transition-colors ${
                ignoreAcceptedDiffs ? 'bg-primary' : 'bg-muted-foreground/35'
              }`}
            >
              <span
                className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-transform ${
                  ignoreAcceptedDiffs ? 'left-3' : 'left-0.5'
                }`}
              />
            </span>
            <span>Hide Approved Changes</span>
          </button>

          <button
            type="button"
            onClick={handleExportPolicies}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3.5 text-xs font-medium text-foreground cursor-pointer transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={onResetPolicies}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] px-3.5 text-xs font-medium text-foreground cursor-pointer transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Reset</span>
          </button>

          {onOpenCompare && (
            <button
              type="button"
              onClick={onOpenCompare}
              data-testid="policies-open-compare"
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--sc-accent)]/12 hover:bg-[var(--sc-accent)]/20 px-3.5 text-xs font-semibold text-primary cursor-pointer transition-colors"
            >
              <span>2. Compare</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Unified Open Architectural 3-Column Sheet (Zero Nested Cages) */}
      <div className="sc-surface-card flex-1 min-h-0 rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)]">
        {/* Column 1: Ignored Headers */}
        <section
          data-testid="policies-card-headers"
          className="lg:col-span-5 flex flex-col justify-between h-full min-h-[340px] lg:min-h-0 overflow-hidden"
        >
          <div className="shrink-0">
            <div className="flex items-center justify-between border-b border-[var(--sc-hairline)] px-4 py-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-foreground">
                  1. Ignored Headers ({filteredRules.length})
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Skip harmless headers that change on every request.
                </p>
              </div>
            </div>

            {onAddHeaderRule && (
              <form
                onSubmit={handleAddRule}
                className="flex flex-wrap items-center gap-2 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/60 p-3"
              >
                <input
                  type="text"
                  value={newHeaderField}
                  onChange={(e) => setNewHeaderField(e.target.value)}
                  placeholder="Header (e.g. x-cache)"
                  aria-label="Header rule field"
                  className="studio-input h-8 min-w-[140px] flex-1 rounded-xl px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground"
                />
                <input
                  type="text"
                  value={newHeaderNote}
                  onChange={(e) => setNewHeaderNote(e.target.value)}
                  placeholder="Short note (optional)"
                  aria-label="Header rule note"
                  className="studio-input h-8 min-w-[120px] flex-1 rounded-xl px-3 text-xs text-foreground placeholder:text-muted-foreground"
                />
                <button
                  type="submit"
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-[0_6px_16px_-4px_rgba(37,99,235,0.4)] hover:opacity-95 cursor-pointer shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
            {filteredRules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-[var(--sc-surface-soft)]/50 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-foreground">
                      {rule.kind}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {rule.comparisonId}
                      {rule.testId ? ` · ${rule.testId}` : ''}
                    </span>
                  </div>
                  {rule.note && (
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {rule.note}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleRuleEnabled(rule.id)}
                    className={`inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-medium cursor-pointer transition-colors ${
                      rule.enabled
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                        : 'bg-[var(--sc-surface-soft)] text-muted-foreground'
                    }`}
                  >
                    {rule.enabled ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onCloneRule) {
                        onCloneRule(rule.id);
                      } else {
                        setNewHeaderField(`${rule.kind}-copy`);
                        setNewHeaderNote(rule.note ? `${rule.note} (Copy)` : 'Cloned rule');
                      }
                    }}
                    data-testid={`clone-rule-btn-${rule.id}`}
                    aria-label={`Clone rule ${rule.kind}`}
                    title={`Clone rule ${rule.kind}`}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] border border-[var(--sc-hairline)] px-2 text-[11px] font-medium text-foreground cursor-pointer transition-colors"
                  >
                    <Copy className="h-3 w-3 text-muted-foreground" />
                    <span>Clone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label={`Delete rule ${rule.kind}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:text-rose-600 hover:bg-[var(--sc-surface-hover)] cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {filteredRules.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No ignored headers yet. Add one above or click Accept in Compare.
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/40 px-4 py-2.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Active header rules</span>
            <span className="font-mono font-semibold text-foreground tabular-nums">
              {acceptedRules.filter((r) => r.enabled).length} of {acceptedRules.length}
            </span>
          </div>
        </section>

        {/* Column 2: Allowed Cookies */}
        <section
          data-testid="policies-card-cookies"
          className="lg:col-span-3 flex flex-col justify-between h-full min-h-[340px] lg:min-h-0 overflow-hidden"
        >
          <div className="shrink-0">
            <div className="flex items-center justify-between border-b border-[var(--sc-hairline)] px-4 py-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-foreground">
                  2. Allowed Cookies ({filteredCookies.length})
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Cookies that may safely differ across envs.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleAddCookie}
              className="flex items-center gap-2 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/60 p-3"
            >
              <input
                type="text"
                value={newCookie}
                onChange={(e) => setNewCookie(e.target.value)}
                placeholder="Cookie name (e.g. edge_region)"
                aria-label="Cookie name"
                data-testid="add-cookie-policy-input"
                className="studio-input h-8 flex-1 min-w-0 rounded-xl px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground"
              />
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-[0_6px_16px_-4px_rgba(37,99,235,0.4)] hover:opacity-95 cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
            {filteredCookies.map((cookie) => (
              <div
                key={cookie}
                className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-[var(--sc-surface-soft)]/50 transition-colors"
              >
                <span className="font-mono text-foreground truncate">{cookie}</span>
                <button
                  type="button"
                  onClick={() => onRemoveCookiePolicy(cookie)}
                  aria-label={`Remove cookie ${cookie}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-rose-600 cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {filteredCookies.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No allowed cookies yet.
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/40 px-4 py-2.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Allowed cookies</span>
            <span className="font-mono font-semibold text-foreground tabular-nums">
              {acceptedCookies.length} total
            </span>
          </div>
        </section>

        {/* Column 3: Approved Visual Changes */}
        <section
          data-testid="policies-card-visual"
          className="lg:col-span-4 flex flex-col justify-between h-full min-h-[340px] lg:min-h-0 overflow-hidden"
        >
          <div className="shrink-0 border-b border-[var(--sc-hairline)] px-4 py-3">
            <h2 className="font-display text-sm font-semibold text-foreground">
              3. Approved Visual Changes ({filteredVisual.length + filteredVisualParams.length})
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Planned layout or banner updates marked as expected.
            </p>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
            {filteredVisual.map((testId) => (
              <div
                key={`full-${testId}`}
                className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-[var(--sc-surface-soft)]/50 transition-colors"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-foreground">
                    {testId}
                  </span>
                  <span className="ml-2 text-[11px] text-muted-foreground">
                    Full page approved
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveVisualPolicy(testId)}
                  aria-label={`Remove visual baseline ${testId}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-rose-600 cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {filteredVisualParams.map(({ testId, paramId }) => (
              <div
                key={`param-${testId}-${paramId}`}
                className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-[var(--sc-surface-soft)]/50 transition-colors"
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-semibold text-foreground">
                    {testId}
                  </span>
                  <span className="mx-1.5 text-muted-foreground">·</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {paramId}
                  </span>
                </div>
                {onRemoveVisualParamPolicy && (
                  <button
                    type="button"
                    onClick={() => onRemoveVisualParamPolicy(testId, paramId)}
                    aria-label={`Remove accepted visual parameter ${paramId} on ${testId}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-rose-600 cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {filteredVisual.length === 0 && filteredVisualParams.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground leading-relaxed">
                No visual changes approved yet. Approve planned updates from Compare → Visual.
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/40 px-4 py-2.5 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Approved visual items</span>
            <span className="font-mono font-semibold text-foreground tabular-nums">
              {filteredVisual.length + filteredVisualParams.length} active
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
