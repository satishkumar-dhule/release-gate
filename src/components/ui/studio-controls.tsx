import React from 'react';
import { AlertTriangle, Check, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { motion } from 'motion/react';
import { OverallVerdict } from '../../engine/types';

export interface StudioSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  size?: 'default' | 'sm';
  className?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

export const StudioSearchInput: React.FC<StudioSearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Search…',
  ariaLabel = 'Search',
  testId,
  size = 'default',
  className = '',
  inputRef,
  onKeyDown,
}) => {
  const heightCls = size === 'sm' ? 'h-7 text-[11px] rounded-md' : 'h-8 text-xs rounded-lg';
  const iconTopCls = size === 'sm' ? 'top-1.75' : 'top-2.25';

  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search
        className={`pointer-events-none absolute left-2.5 ${iconTopCls} h-3.5 w-3.5 text-muted-foreground`}
      />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
        className={`studio-input ${heightCls} w-full pl-8 pr-7 text-foreground placeholder:text-muted-foreground`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={`Clear ${ariaLabel}`}
          className={`absolute right-2 ${iconTopCls} text-muted-foreground hover:text-foreground cursor-pointer`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

export interface StudioSegmentedOption<T extends string> {
  id: T;
  label: React.ReactNode;
  count?: number | string;
  testId?: string;
  title?: string;
}

export interface StudioSegmentedControlProps<T extends string> {
  options: ReadonlyArray<StudioSegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  layoutId?: string;
  size?: 'default' | 'sm';
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

export function StudioSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = 'default',
  ariaLabel,
  testId,
  className = '',
}: StudioSegmentedControlProps<T>) {
  const trackCls = size === 'sm' ? 'sc-segmented-sm' : 'sc-segmented';
  const btnCls =
    size === 'sm'
      ? 'h-6 rounded-[5px] px-2.5 text-[11px]'
      : 'h-7 rounded-md px-3 text-xs';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`${trackCls} ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={opt.testId}
            title={opt.title}
            onClick={() => onChange(opt.id)}
            className={`relative inline-flex items-center justify-center gap-1.5 ${btnCls} font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              active
                ? 'font-semibold text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {active &&
              (layoutId ? (
                <motion.span
                  layoutId={layoutId}
                  transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                  aria-hidden="true"
                  className={`absolute inset-0 ${
                    size === 'sm' ? 'rounded-[5px]' : 'rounded-md'
                  } bg-primary shadow-xs`}
                />
              ) : (
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 ${
                    size === 'sm' ? 'rounded-[5px]' : 'rounded-md'
                  } bg-primary shadow-xs`}
                />
              ))}
            <span className="relative z-10">{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`relative z-10 font-mono text-[10px] tabular-nums ${
                  active ? 'text-primary-foreground/85' : 'text-muted-foreground'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface StudioSwitchProps {
  checked: boolean;
  onToggle: () => void;
  label?: React.ReactNode;
  title?: string;
  testId?: string;
  size?: 'default' | 'sm';
  className?: string;
}

export const StudioSwitch: React.FC<StudioSwitchProps> = ({
  checked,
  onToggle,
  label,
  title,
  testId,
  size = 'default',
  className = '',
}) => {
  const btnSizeCls = size === 'sm' ? 'sc-btn sc-btn-sm sc-btn-secondary' : 'sc-btn sc-btn-secondary';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      data-testid={testId}
      title={title}
      className={`${btnSizeCls} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-3.5 w-6 rounded-full relative transition-colors shrink-0 ${
          checked ? 'bg-primary' : 'bg-muted-foreground/35'
        }`}
      >
        <span
          className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-transform ${
            checked ? 'left-3' : 'left-0.5'
          }`}
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
};

export interface StudioVerdictBadgeProps {
  verdict: OverallVerdict | 'PASS' | 'FAIL';
  labelOverride?: string;
  size?: 'default' | 'sm';
  testId?: string;
  className?: string;
}

export const StudioVerdictBadge: React.FC<StudioVerdictBadgeProps> = ({
  verdict,
  labelOverride,
  size = 'default',
  testId,
  className = '',
}) => {
  const heightCls = size === 'sm' ? 'h-6 px-2 text-[10px]' : 'h-7 px-2.5 text-[11px]';

  if (verdict === 'NO-GO' || verdict === 'FAIL') {
    return (
      <span
        data-testid={testId}
        className={`inline-flex ${heightCls} items-center gap-1 rounded-md bg-rose-500/12 border border-rose-500/25 font-mono font-bold tracking-tight tabular-nums text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0 ${className}`}
      >
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        <span>{labelOverride || verdict}</span>
      </span>
    );
  }
  if (verdict === 'REVIEW') {
    return (
      <span
        data-testid={testId}
        className={`inline-flex ${heightCls} items-center gap-1 rounded-md bg-amber-500/12 border border-amber-500/25 font-mono font-bold tracking-tight tabular-nums text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0 ${className}`}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{labelOverride || verdict}</span>
      </span>
    );
  }
  if (verdict === 'GO' || verdict === 'PASS') {
    return (
      <span
        data-testid={testId}
        className={`inline-flex ${heightCls} items-center gap-1 rounded-md bg-emerald-500/12 border border-emerald-500/25 font-mono font-bold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0 ${className}`}
      >
        {verdict === 'PASS' ? (
          <Check className="h-3 w-3 shrink-0" />
        ) : (
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{labelOverride || verdict}</span>
      </span>
    );
  }
  return (
    <span
      data-testid={testId}
      className={`inline-flex ${heightCls} items-center gap-1 rounded-md bg-[var(--sc-surface-soft)] border border-[var(--sc-hairline)] font-mono font-semibold tracking-tight tabular-nums text-muted-foreground whitespace-nowrap shrink-0 ${className}`}
    >
      <span>{labelOverride || (verdict === 'NONE' ? 'Awaiting Run' : verdict)}</span>
    </span>
  );
};
