import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Clock,
  Copy,
  ExternalLink,
  Filter,
  Info,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  filterNotifications,
  notificationStore,
  notify,
  playNotificationChime,
  type AppNotification,
  type NotificationCategory,
  type NotificationSeverity,
} from '../engine/notificationEngine';
import type { WorkbenchViewMode } from '../engine/workbenchModel';

export interface NotificationCenterDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  onNavigateToView?: (view: WorkbenchViewMode, appId?: string) => void;
}

function severityIcon(severity: NotificationSeverity) {
  switch (severity) {
    case 'error':
      return <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />;
    case 'warning':
      return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />;
    case 'success':
      return <Check className="h-4 w-4 text-emerald-500 shrink-0" />;
    case 'info':
    default:
      return <Info className="h-4 w-4 text-sky-500 shrink-0" />;
  }
}

function categoryLabel(cat: NotificationCategory): string {
  switch (cat) {
    case 'GATE_RUN':
      return 'Release Gate';
    case 'QUOTA_CAPACITY':
      return 'Capacity & Quota';
    case 'TENANT_RBAC':
      return 'Team & RBAC';
    case 'SECURITY_AUDIT':
      return 'Security Audit';
    case 'SYSTEM_PROBE':
    default:
      return 'System Probe';
  }
}

function formatRelativeTime(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `${Math.max(1, diffSec)}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
  } catch {
    return 'recently';
  }
}

export const NotificationCenterDrawer: React.FC<NotificationCenterDrawerProps> = ({
  open,
  onClose,
  notifications,
  onNavigateToView,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'UNREAD' | 'ALERTS' | 'RUNS'>('ALL');
  const [copiedTraceId, setCopiedTraceId] = useState<string | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(() => notificationStore.isAudioEnabled());

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filtered = useMemo(() => {
    let unreadOnly = false;
    let severity: NotificationSeverity | 'ALL' = 'ALL';
    let category: NotificationCategory | 'ALL' = 'ALL';

    if (activeFilter === 'UNREAD') {
      unreadOnly = true;
    } else if (activeFilter === 'ALERTS') {
      // filter in custom step below for warning/error
    } else if (activeFilter === 'RUNS') {
      category = 'GATE_RUN';
    }

    let list = filterNotifications(notifications, {
      search: searchQuery,
      unreadOnly,
      category,
      severity,
    });

    if (activeFilter === 'ALERTS') {
      list = list.filter((n) => n.severity === 'warning' || n.severity === 'error');
    }

    return list;
  }, [notifications, searchQuery, activeFilter]);

  const handleCopyTrace = (traceId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(traceId).catch(() => undefined);
      setCopiedTraceId(traceId);
      setTimeout(() => setCopiedTraceId(null), 1800);
    }
  };

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    notificationStore.setAudioEnabled(next);
    setAudioEnabled(next);
    if (next) {
      playNotificationChime('info');
    }
  };

  const handleTriggerSimulatedNotification = () => {
    const kinds = [
      () =>
        notify.success('Synthetic Canary Run Finished', 'Canary ak-www-prod matched 100% with $0 AI VLM cost.', {
          category: 'GATE_RUN',
          traceId: `tr-sim-${Date.now().toString(36)}`,
          actionLabel: '2. Compare',
          actionViewMode: 'workbench',
        }),
      () =>
        notify.warning('Daily Quota 80% Reached', 'Workspace has used 80/100 daily synthetic runs.', {
          category: 'QUOTA_CAPACITY',
          traceId: `tr-quota-${Date.now().toString(36)}`,
          actionLabel: 'Usage & Limits',
          actionViewMode: 'config',
        }),
      () =>
        notify.info('Zero-Secret Reproduction Active', 'cURL commands stripped sensitive headers automatically.', {
          category: 'SECURITY_AUDIT',
          traceId: `tr-sec-${Date.now().toString(36)}`,
          actionLabel: '2. Compare',
          actionViewMode: 'workbench',
        }),
    ];
    const pick = kinds[Math.floor(Math.random() * kinds.length)];
    pick();
  };

  if (!open) return null;

  return (
    <div
      data-testid="notification-center-overlay"
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 320 }}
        data-testid="notification-center-drawer"
        className="w-full max-w-md h-full bg-background border-l border-[var(--sc-hairline)] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header toolbar */}
        <div className="sc-toolbar px-4 py-3 shrink-0 flex items-center justify-between border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-elevated)]">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <h2 className="font-display text-sm font-semibold text-foreground">
              Notification Center
            </h2>
            {unreadCount > 0 && (
              <span
                data-testid="notification-drawer-unread-badge"
                className="sc-badge bg-primary/15 text-primary font-mono text-[11px] font-bold"
              >
                {unreadCount} unread
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleAudio}
              title={audioEnabled ? 'Mute notification sound' : 'Enable notification audio chime'}
              aria-label={audioEnabled ? 'Audio chime enabled' : 'Audio chime muted'}
              data-testid="btn-toggle-notif-audio"
              className="sc-btn sc-btn-icon-sm sc-btn-secondary text-muted-foreground hover:text-foreground"
            >
              {audioEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-primary" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              data-testid="btn-close-notifications"
              className="sc-btn sc-btn-icon-sm sc-btn-secondary text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="px-4 py-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/40 space-y-2 shrink-0">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter notifications or trace ID…"
              aria-label="Search notifications"
              data-testid="input-notif-search"
              className="studio-input h-7.5 w-full text-xs font-mono px-2.5"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs text-muted-foreground hover:text-foreground px-1"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'ALL', label: 'All', count: notifications.length },
                  { id: 'UNREAD', label: 'Unread', count: unreadCount },
                  {
                    id: 'ALERTS',
                    label: 'Alerts',
                    count: notifications.filter(
                      (n) => n.severity === 'warning' || n.severity === 'error'
                    ).length,
                  },
                  {
                    id: 'RUNS',
                    label: 'Runs',
                    count: notifications.filter((n) => n.category === 'GATE_RUN').length,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  data-testid={`notif-filter-${tab.id.toLowerCase()}`}
                  className={`sc-btn sc-btn-sm h-6 px-2 text-[11px] font-medium transition-colors ${
                    activeFilter === tab.id ? 'sc-btn-primary' : 'sc-btn-secondary'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] opacity-80">({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => notificationStore.markAllAsRead()}
                  title="Mark all notifications as read"
                  data-testid="btn-mark-all-read"
                  className="sc-btn sc-btn-sm sc-btn-secondary h-6 px-1.5 text-[10px]"
                >
                  <CheckCheck className="h-3 w-3" />
                  <span className="hidden sm:inline">Mark all read</span>
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => notificationStore.clearAll()}
                  title="Clear all notifications"
                  data-testid="btn-clear-all-notifs"
                  className="sc-btn sc-btn-sm sc-btn-secondary h-6 px-1.5 text-[10px] text-muted-foreground hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Notification List Scroll Viewport */}
        <div
          data-testid="notification-center-list"
          className="flex-1 overflow-y-auto divide-y divide-[var(--sc-hairline)] p-2"
        >
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center text-muted-foreground">
              <Bell className="h-8 w-8 stroke-[1.25] text-muted-foreground/40 mb-2" />
              <p className="text-xs font-semibold text-foreground">No notifications found</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {searchQuery
                  ? 'No notifications match your current filter query.'
                  : 'Your notification inbox is clean.'}
              </p>
              <button
                type="button"
                onClick={handleTriggerSimulatedNotification}
                data-testid="btn-simulate-test-notif-empty"
                className="sc-btn sc-btn-sm sc-btn-secondary mt-4 text-[11px]"
              >
                <Sparkles className="h-3 w-3 text-primary" />
                <span>Simulate Test Notification</span>
              </button>
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                data-testid={`notification-item-${item.id}`}
                className={`p-3 rounded-lg transition-colors group relative ${
                  item.read
                    ? 'bg-transparent hover:bg-[var(--sc-surface-soft)]/50'
                    : 'bg-primary/5 hover:bg-primary/8 border-l-2 border-primary'
                }`}
                onClick={() => {
                  if (!item.read) {
                    notificationStore.markAsRead(item.id);
                  }
                }}
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5">{severityIcon(item.severity)}</div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3
                        className={`text-xs font-semibold truncate ${
                          item.read ? 'text-foreground' : 'text-foreground font-bold'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <span className="text-[10px] font-mono text-muted-foreground whitespace-nowrap shrink-0">
                        {formatRelativeTime(item.timestamp)}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                      {item.message}
                    </p>

                    {/* Metadata & Actions row */}
                    <div className="flex flex-wrap items-center gap-2 mt-2 pt-1 border-t border-[var(--sc-hairline)]/50 text-[10px] text-muted-foreground font-mono">
                      <span>{categoryLabel(item.category)}</span>

                      {item.traceId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyTrace(item.traceId!);
                            }}
                            title="Click to copy trace ID"
                            className="inline-flex items-center gap-1 hover:text-foreground text-muted-foreground"
                          >
                            <span>{item.traceId}</span>
                            {copiedTraceId === item.traceId ? (
                              <Check className="h-2.5 w-2.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                          </button>
                        </>
                      )}

                      {item.actionLabel && (
                        <div className="ml-auto">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              notificationStore.markAsRead(item.id);
                              if (item.actionViewMode && onNavigateToView) {
                                onNavigateToView(
                                  item.actionViewMode as WorkbenchViewMode,
                                  item.actionAppId
                                );
                                onClose();
                              }
                            }}
                            className="sc-btn sc-btn-sm sc-btn-accent h-5 px-2 text-[10px]"
                          >
                            <span>{item.actionLabel}</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      notificationStore.removeNotification(item.id);
                    }}
                    title="Delete notification"
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-rose-500 p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer info & test trigger */}
        <div className="p-3 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-elevated)] shrink-0 flex items-center justify-between text-xs text-muted-foreground font-mono">
          <button
            type="button"
            onClick={handleTriggerSimulatedNotification}
            data-testid="btn-simulate-test-notif-footer"
            className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
          >
            <Sparkles className="h-3 w-3 text-primary" />
            <span>Test Notification</span>
          </button>

          <span className="text-[10px]">
            {audioEnabled ? 'Audio Chimes ON' : 'Audio Chimes Muted'}
          </span>
        </div>
      </motion.aside>
    </div>
  );
};
