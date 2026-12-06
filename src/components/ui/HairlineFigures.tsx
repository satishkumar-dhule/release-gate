import React, { useState } from 'react';
import {
  Branches,
  Cabinet,
  Dish,
  Exploded,
  Hub,
  Patch,
  Phosphor,
  Rebuild,
  Relay,
  Router,
  Sieve,
  Slow,
  Stack,
  Terminal,
  Terrain,
  Vault,
} from '@lucasmarkes/hairline/react';

export type HairlineFigureId =
  | 'router'
  | 'exploded'
  | 'sieve'
  | 'relay'
  | 'terminal'
  | 'terrain'
  | 'vault'
  | 'patch'
  | 'branches'
  | 'cabinet'
  | 'dish'
  | 'hub'
  | 'stack'
  | 'rebuild'
  | 'slow'
  | 'phosphor';

export interface HairlineFigureMeta {
  id: HairlineFigureId;
  title: string;
  domainRole: string;
  captionHint: string;
}

export const HAIRLINE_FIGURE_CATALOG: HairlineFigureMeta[] = [
  {
    id: 'router',
    title: 'Router',
    domainRole: 'Edge PoP directional routing',
    captionHint: 'Antennas lean toward pointer across regional PoPs',
  },
  {
    id: 'exploded',
    title: 'Exploded',
    domainRole: '4-layer release gate inspection',
    captionHint: 'Move across to open layers; move down to pick a gate plane',
  },
  {
    id: 'sieve',
    title: 'Sieve',
    domainRole: '3-stage regression filter mesh',
    captionHint: 'Pointer height lifts Headers, Cookies, or Visual mesh clear',
  },
  {
    id: 'relay',
    title: 'Relay',
    domainRole: 'Multi-CDN hop-by-hop propagation',
    captionHint: 'Path from hub to edge leaf lights hop by hop',
  },
  {
    id: 'terminal',
    title: 'Terminal',
    domainRole: 'Zero-secret curl --resolve probe',
    captionHint: 'Pointer height scrolls probe log and lifts active line',
  },
  {
    id: 'terrain',
    title: 'Terrain',
    domainRole: '81-pillar global latency plinth',
    captionHint: 'Pillars rise around pointer across edge mesh',
  },
  {
    id: 'vault',
    title: 'Vault',
    domainRole: 'SHA-256 double-entry ledger lock',
    captionHint: 'Circle pointer to turn dial; on 40 the three bolts draw back',
  },
  {
    id: 'patch',
    title: 'Patch',
    domainRole: '24-port environment hostMap bay',
    captionHint: 'Cable under pointer lifts while neighbors lean away',
  },
  {
    id: 'branches',
    title: 'Branches',
    domainRole: 'Preview vs. Main release commit graph',
    captionHint: 'Commit under pointer rises with its upstream history',
  },
  {
    id: 'cabinet',
    title: 'Cabinet',
    domainRole: '12-blade AWS Synthetics canary rack',
    captionHint: 'Pointer height pulls nearest canary blades out on rails',
  },
];

export interface HairlineFigureProps {
  pointerX?: number;
  pointerY?: number;
  intensity?: number;
  play?: boolean;
  theme?: 'auto' | 'light' | 'dark';
  className?: string;
}

function renderRawHairlineFigure(
  figureId: HairlineFigureId,
  props: {
    intensity: number;
    play: boolean;
    theme: 'auto' | 'light' | 'dark';
    label: string;
    onRead: (text: string) => void;
    className?: string;
  }
) {
  switch (figureId) {
    case 'router':
      return <Router {...props} />;
    case 'exploded':
      return <Exploded {...props} />;
    case 'sieve':
      return <Sieve {...props} />;
    case 'relay':
      return <Relay {...props} />;
    case 'terminal':
      return <Terminal {...props} />;
    case 'terrain':
      return <Terrain {...props} />;
    case 'vault':
      return <Vault {...props} />;
    case 'patch':
      return <Patch {...props} />;
    case 'branches':
      return <Branches {...props} />;
    case 'cabinet':
      return <Cabinet {...props} />;
    case 'dish':
      return <Dish {...props} />;
    case 'hub':
      return <Hub {...props} />;
    case 'stack':
      return <Stack {...props} />;
    case 'rebuild':
      return <Rebuild {...props} />;
    case 'slow':
      return <Slow {...props} />;
    case 'phosphor':
      return <Phosphor {...props} />;
    default:
      return <Router {...props} />;
  }
}

/**
 * HairlinePlinthCard — Wraps a real `@lucasmarkes/hairline/react` isometric figure
 * in a Hallmark Cobalt ruled architectural plinth with live `onRead` telemetry readout.
 */
export const HairlinePlinthCard: React.FC<{
  figureId: HairlineFigureId;
  badgeText?: string;
  subText?: string;
  intensity?: number;
  play?: boolean;
  theme?: 'auto' | 'light' | 'dark';
  testId: string;
  className?: string;
}> = ({
  figureId,
  badgeText,
  subText,
  intensity = 0.72,
  play = true,
  theme = 'auto',
  testId,
  className = '',
}) => {
  const meta =
    HAIRLINE_FIGURE_CATALOG.find((f) => f.id === figureId) || HAIRLINE_FIGURE_CATALOG[0];
  const [readout, setReadout] = useState<string>('');

  return (
    <div
      data-testid={testId}
      className={`relative flex flex-col justify-between overflow-hidden border border-[var(--sc-hairline)] bg-[var(--hairline-plate)] select-none ${className}`}
    >
      {/* Top 1px Ruled Telemetry Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--sc-hairline)] px-2.5 py-1.5 font-mono text-[10px]">
        <span className="font-semibold text-[var(--sc-ink)] truncate">
          {badgeText || `${meta.title} · ${meta.domainRole}`}
        </span>
        <span
          data-testid={`${testId}-readout`}
          className="text-[var(--sc-accent)] font-semibold tabular-nums shrink-0"
        >
          {readout || subText || 'interactive'}
        </span>
      </div>

      {/* Live @lucasmarkes/hairline/react 5:4 Figure Canvas */}
      <div className="relative w-full flex-1 flex items-center justify-center p-1.5">
        <div className="w-full max-w-[240px]">
          {renderRawHairlineFigure(figureId, {
            intensity,
            play,
            theme,
            label: `${meta.title}: ${meta.domainRole}`,
            onRead: setReadout,
            className: 'w-full',
          })}
        </div>
      </div>

      {/* Bottom Ruled Caption Strip */}
      {subText && (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--sc-hairline)] px-2.5 py-1 font-mono text-[10px] text-[var(--sc-ink-soft)]">
          <span className="truncate">{meta.domainRole}</span>
          <span className="tabular-nums text-[var(--sc-ink)] shrink-0">{subText}</span>
        </div>
      )}
    </div>
  );
};

export const HairlineRouter: React.FC<
  HairlineFigureProps & { popCode?: string; edgeIp?: string }
> = ({ popCode = 'IAD', edgeIp, intensity = 0.75, play = true, theme = 'auto', className = '' }) => (
  <HairlinePlinthCard
    figureId="router"
    badgeText={`PoP ${popCode} · Edge Router`}
    subText={edgeIp}
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-router"
    className={className}
  />
);

export const HairlineExploded: React.FC<
  HairlineFigureProps & {
    activeLayer?: number;
    labels?: [string, string, string];
  }
> = ({
  activeLayer = 2,
  labels = ['1. Headers & Redirects', '2. Set-Cookie Parity', '3. Visual AI Gate'],
  intensity = 0.78,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="exploded"
    badgeText="Exploded · 4-Layer Gate"
    subText={labels[activeLayer] || labels[0]}
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-exploded"
    className={className}
  />
);

export const HairlineTerminal: React.FC<HairlineFigureProps> = ({
  intensity = 0.72,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="terminal"
    badgeText="Terminal · Zero-Secret Probe"
    subText="curl --resolve"
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-terminal"
    className={className}
  />
);

export const HairlineTerrain: React.FC<HairlineFigureProps> = ({
  intensity = 0.76,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="terrain"
    badgeText="Terrain · 81-Pillar Edge Plinth"
    subText="9 Global PoPs"
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-terrain"
    className={className}
  />
);

export const HairlineSieve: React.FC<HairlineFigureProps & { subText?: string }> = ({
  subText = '3-Dim Filter',
  intensity = 0.76,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="sieve"
    badgeText="Sieve · 3-Mesh Regression Filter"
    subText={subText}
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-sieve"
    className={className}
  />
);

export const HairlineVault: React.FC<HairlineFigureProps & { subText?: string }> = ({
  subText = 'SHA-256 Verified',
  intensity = 0.75,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="vault"
    badgeText="Vault · Double-Entry Ledger"
    subText={subText}
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-vault"
    className={className}
  />
);

export const HairlinePatch: React.FC<HairlineFigureProps & { subText?: string }> = ({
  subText = '24-Port hostMap',
  intensity = 0.75,
  play = true,
  theme = 'auto',
  className = '',
}) => (
  <HairlinePlinthCard
    figureId="patch"
    badgeText="Patch · Edge Host Mapping"
    subText={subText}
    intensity={intensity}
    play={play}
    theme={theme}
    testId="hairline-patch"
    className={className}
  />
);

/**
 * HairlineInteractiveStage — Full multi-figure interactive laboratory powered
 * by `@lucasmarkes/hairline/react` with figure switcher, intensity keycaps,
 * auto-loop toggle, and live `onRead` isometric readout.
 */
export const HairlineInteractiveStage: React.FC<{
  defaultFigure?: HairlineFigureId;
  allowedFigures?: HairlineFigureId[];
  compact?: boolean;
  theme?: 'auto' | 'light' | 'dark';
  className?: string;
}> = ({
  defaultFigure = 'router',
  allowedFigures = ['router', 'exploded', 'sieve', 'relay', 'terminal', 'vault', 'patch', 'terrain'],
  compact = false,
  theme = 'auto',
  className = '',
}) => {
  const [activeFigure, setActiveFigure] = useState<HairlineFigureId>(defaultFigure);
  const [intensity, setIntensity] = useState<number>(0.75);
  const [play, setPlay] = useState<boolean>(true);
  const [readout, setReadout] = useState<string>('');

  const catalogSlice = HAIRLINE_FIGURE_CATALOG.filter((f) => allowedFigures.includes(f.id));
  const currentMeta =
    HAIRLINE_FIGURE_CATALOG.find((f) => f.id === activeFigure) || HAIRLINE_FIGURE_CATALOG[0];

  return (
    <div
      data-testid="hairline-interactive-stage"
      className={`flex flex-col justify-between border border-[var(--sc-hairline)] bg-[var(--hairline-plate)] select-none ${className}`}
    >
      {/* Top Bar: Figure Selector Keycaps + Live Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sc-hairline)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Hairline isometric figures">
          {catalogSlice.map((fig) => {
            const active = fig.id === activeFigure;
            return (
              <button
                key={fig.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`hairline-switch-${fig.id}`}
                onClick={() => setActiveFigure(fig.id)}
                className={`h-6 px-2 rounded text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--sc-accent)] text-[var(--sc-accent-ink)] font-semibold'
                    : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)] hover:bg-[var(--sc-surface-soft)]'
                }`}
              >
                {fig.title}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span
            data-testid="hairline-live-readout"
            className="text-[var(--sc-accent)] font-semibold tabular-nums"
          >
            {readout || '0.75×'}
          </span>
          <button
            type="button"
            onClick={() => setPlay((p) => !p)}
            data-testid="hairline-play-toggle"
            className="h-6 px-2 rounded border border-[var(--sc-hairline-strong)] bg-[var(--sc-surface)] text-[10px] font-mono font-semibold text-[var(--sc-ink)] cursor-pointer"
          >
            {play ? 'Auto · On' : 'Pointer'}
          </button>
        </div>
      </div>

      {/* Center Isometric Figure Plinth */}
      <div className="relative flex-1 flex items-center justify-center p-2 sm:p-3 min-h-[168px]">
        <div className={compact ? 'w-full max-w-[230px]' : 'w-full max-w-[300px]'}>
          {renderRawHairlineFigure(activeFigure, {
            intensity,
            play,
            theme,
            label: `${currentMeta.title}: ${currentMeta.domainRole}`,
            onRead: setReadout,
            className: 'w-full',
          })}
        </div>
      </div>

      {/* Bottom Ruled Telemetry & Intensity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sc-hairline)] px-3 py-1.5 font-mono text-[10px] text-[var(--sc-ink-soft)]">
        <span className="truncate">
          <strong className="text-[var(--sc-ink)]">{currentMeta.title}</strong> · {currentMeta.captionHint}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <span>Intensity:</span>
          {[0.35, 0.75, 1.0].map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setIntensity(val)}
              className={`px-1.5 py-0.5 rounded cursor-pointer tabular-nums ${
                intensity === val
                  ? 'bg-[var(--sc-accent)] text-[var(--sc-accent-ink)] font-semibold'
                  : 'hover:text-[var(--sc-ink)]'
              }`}
            >
              {val.toFixed(2)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
