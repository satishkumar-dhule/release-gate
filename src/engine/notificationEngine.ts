/**
 * Enterprise Notification & Toast Dispatcher Engine
 * =================================================
 * Decoupled, production-grade notification pipeline supporting:
 * - Real-time in-app notification center store with persistence (localStorage)
 * - Sonner toast bridge with rich actions, descriptions & trace IDs
 * - Synthesized Web Audio API sound cues (muted by default / toggleable)
 * - Categorized events: GATE_RUN, QUOTA_CAPACITY, TENANT_RBAC, SECURITY_AUDIT, SYSTEM_PROBE
 * - Pure filtering, search, and unread accounting for deterministic testing (`node:test`)
 */

import { toast } from 'sonner';

export type NotificationCategory =
  | 'GATE_RUN'
  | 'QUOTA_CAPACITY'
  | 'TENANT_RBAC'
  | 'SECURITY_AUDIT'
  | 'SYSTEM_PROBE';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'error';

export interface NotificationAction {
  label: string;
  onClick: () => void;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  category: NotificationCategory;
  timestamp: string;
  read: boolean;
  traceId?: string;
  appId?: string;
  actionLabel?: string;
  actionViewMode?: string;
  actionAppId?: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationFilterOptions {
  category?: NotificationCategory | 'ALL';
  severity?: NotificationSeverity | 'ALL';
  unreadOnly?: boolean;
  search?: string;
}

const IS_BROWSER = typeof window !== 'undefined';
const STORAGE_KEY = 'srg_notifications_v1';
const AUDIO_PREF_KEY = 'srg_notifications_audio_enabled';

/**
 * Deterministic seed notifications to demonstrate initial fleet health
 */
export function createSeedNotifications(): AppNotification[] {
  const now = Date.now();
  return [
    {
      id: 'notif-seed-1',
      title: 'Global Edge Fleet Initialized',
      message: '14 default properties and 9 global Edge PoPs connected across AWS & Akamai networks.',
      severity: 'success',
      category: 'GATE_RUN',
      timestamp: new Date(now - 1000 * 60 * 18).toISOString(),
      read: false,
      traceId: 'tr-edge-init-01',
      actionLabel: '1. Sites',
      actionViewMode: 'synthetics',
    },
    {
      id: 'notif-seed-2',
      title: 'Capacity & Quota Health Check',
      message: 'Workspace quota utilization is healthy (< 20% peak). 0 actions throttled.',
      severity: 'info',
      category: 'QUOTA_CAPACITY',
      timestamp: new Date(now - 1000 * 60 * 45).toISOString(),
      read: false,
      traceId: 'tr-quota-check-02',
      actionLabel: 'Usage & Limits',
      actionViewMode: 'config',
    },
    {
      id: 'notif-seed-3',
      title: 'Zero-Secret Reproduction Active',
      message: 'All generated curl --resolve commands and Synthetics telemetry strip authorization secrets.',
      severity: 'info',
      category: 'SECURITY_AUDIT',
      timestamp: new Date(now - 1000 * 60 * 120).toISOString(),
      read: true,
      traceId: 'tr-sec-vault-03',
      actionLabel: '2. Compare',
      actionViewMode: 'workbench',
    },
  ];
}

/**
 * Plays a soft, non-intrusive synthesized audio chime via Web Audio API.
 * Never throws, gracefully returns if blocked or unsupported.
 */
export function playNotificationChime(severity: NotificationSeverity = 'info'): void {
  if (!IS_BROWSER) return;
  try {
    const audioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioContextClass) return;

    const ctx = new audioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const now = ctx.currentTime;

    if (severity === 'error') {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(311.13, now + 0.16);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (severity === 'warning') {
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(523.25, now + 0.08);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } else {
      // Success or Info: harmonious chime (523.25Hz -> 659.25Hz)
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    }
  } catch {
    // Audio autoplay or sandbox restriction: silent fallback
  }
}

/**
 * Filter notifications with pure functional logic
 */
export function filterNotifications(
  notifications: readonly AppNotification[],
  options: NotificationFilterOptions = {}
): AppNotification[] {
  const q = (options.search || '').trim().toLowerCase();
  const categoryFilter = options.category || 'ALL';
  const severityFilter = options.severity || 'ALL';
  const unreadOnly = Boolean(options.unreadOnly);

  return notifications.filter((item) => {
    if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
    if (severityFilter !== 'ALL' && item.severity !== severityFilter) return false;
    if (unreadOnly && item.read) return false;

    if (q) {
      const matchTitle = item.title.toLowerCase().includes(q);
      const matchMsg = item.message.toLowerCase().includes(q);
      const matchTrace = (item.traceId || '').toLowerCase().includes(q);
      const matchCat = item.category.toLowerCase().includes(q);
      const matchApp = (item.appId || item.actionAppId || '').toLowerCase().includes(q);
      if (!matchTitle && !matchMsg && !matchTrace && !matchCat && !matchApp) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Central Notification Store
 */
class NotificationStore {
  private notifications: AppNotification[] = [];
  private listeners = new Set<(notifications: AppNotification[]) => void>();
  private audioEnabled = false;

  constructor() {
    this.initFromStorage();
  }

  private initFromStorage(): void {
    if (!IS_BROWSER) {
      this.notifications = createSeedNotifications();
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.notifications = parsed;
        } else {
          this.notifications = createSeedNotifications();
        }
      } else {
        this.notifications = createSeedNotifications();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications));
      }

      this.audioEnabled = localStorage.getItem(AUDIO_PREF_KEY) === 'true';
    } catch {
      this.notifications = createSeedNotifications();
    }
  }

  private saveToStorage(): void {
    if (!IS_BROWSER) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.notifications));
    } catch {
      // QuotaExceeded or private browsing
    }
  }

  private notifyListeners(): void {
    const copy = [...this.notifications];
    for (const listener of this.listeners) {
      try {
        listener(copy);
      } catch (err) {
        console.error('[NotificationStore] Listener error', err);
      }
    }
  }

  public getNotifications(): AppNotification[] {
    return [...this.notifications];
  }

  public getUnreadCount(): number {
    return this.notifications.filter((n) => !n.read).length;
  }

  public isAudioEnabled(): boolean {
    return this.audioEnabled;
  }

  public setAudioEnabled(enabled: boolean): void {
    this.audioEnabled = enabled;
    if (IS_BROWSER) {
      try {
        localStorage.setItem(AUDIO_PREF_KEY, String(enabled));
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: (notifications: AppNotification[]) => void): () => void {
    this.listeners.add(listener);
    listener([...this.notifications]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public addNotification(
    input: {
      title: string;
      message: string;
      severity?: NotificationSeverity;
      category?: NotificationCategory;
      traceId?: string;
      actionLabel?: string;
      actionViewMode?: string;
      actionAppId?: string;
      metadata?: Record<string, unknown>;
    },
    options: {
      showToast?: boolean;
      toastDuration?: number;
      action?: NotificationAction;
    } = {}
  ): AppNotification {
    const severity = input.severity || 'info';
    const category = input.category || 'SYSTEM_PROBE';
    const id = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const notif: AppNotification = {
      id,
      title: input.title,
      message: input.message,
      severity,
      category,
      timestamp: new Date().toISOString(),
      read: false,
      traceId: input.traceId,
      actionLabel: input.actionLabel,
      actionViewMode: input.actionViewMode,
      actionAppId: input.actionAppId,
      metadata: input.metadata,
    };

    // Prepend to list, limit to 200 items in history
    this.notifications = [notif, ...this.notifications].slice(0, 200);
    this.saveToStorage();
    this.notifyListeners();

    // Play chime if audio is enabled
    if (this.audioEnabled) {
      playNotificationChime(severity);
    }

    // Trigger Sonner toast if requested (defaults to true)
    const shouldShowToast = options.showToast !== false;
    if (shouldShowToast && IS_BROWSER) {
      this.dispatchSonnerToast(notif, options);
    }

    return notif;
  }

  private dispatchSonnerToast(
    notif: AppNotification,
    options: { toastDuration?: number; action?: NotificationAction }
  ): void {
    const duration = options.toastDuration || (notif.severity === 'error' ? 6000 : 4000);
    const toastConfig = {
      description: notif.message,
      duration,
      action: options.action
        ? {
            label: options.action.label,
            onClick: options.action.onClick,
          }
        : undefined,
    };

    switch (notif.severity) {
      case 'success':
        toast.success(notif.title, toastConfig);
        break;
      case 'warning':
        toast.warning(notif.title, toastConfig);
        break;
      case 'error':
        toast.error(notif.title, toastConfig);
        break;
      case 'info':
      default:
        toast.info(notif.title, toastConfig);
        break;
    }
  }

  public markAsRead(id: string): void {
    let changed = false;
    this.notifications = this.notifications.map((n) => {
      if (n.id === id && !n.read) {
        changed = true;
        return { ...n, read: true };
      }
      return n;
    });
    if (changed) {
      this.saveToStorage();
      this.notifyListeners();
    }
  }

  public markAllAsRead(): void {
    const hasUnread = this.notifications.some((n) => !n.read);
    if (!hasUnread) return;
    this.notifications = this.notifications.map((n) => ({ ...n, read: true }));
    this.saveToStorage();
    this.notifyListeners();
  }

  public clearAll(): void {
    this.notifications = [];
    this.saveToStorage();
    this.notifyListeners();
  }

  public removeNotification(id: string): void {
    const prevLen = this.notifications.length;
    this.notifications = this.notifications.filter((n) => n.id !== id);
    if (this.notifications.length !== prevLen) {
      this.saveToStorage();
      this.notifyListeners();
    }
  }
}

export const notificationStore = new NotificationStore();

/**
 * Primary convenient dispatcher used across the application.
 * Emits a structured notification, updates the in-app Notification Center,
 * and renders a styled Sonner toast.
 */
export const notify = {
  success: (
    title: string,
    message: string,
    extra?: {
      category?: NotificationCategory;
      traceId?: string;
      actionLabel?: string;
      actionViewMode?: string;
      actionAppId?: string;
      action?: NotificationAction;
      toastDuration?: number;
    }
  ) =>
    notificationStore.addNotification(
      {
        title,
        message,
        severity: 'success',
        category: extra?.category || 'GATE_RUN',
        traceId: extra?.traceId,
        actionLabel: extra?.actionLabel,
        actionViewMode: extra?.actionViewMode,
        actionAppId: extra?.actionAppId,
      },
      { action: extra?.action, toastDuration: extra?.toastDuration }
    ),

  error: (
    title: string,
    message: string,
    extra?: {
      category?: NotificationCategory;
      traceId?: string;
      actionLabel?: string;
      actionViewMode?: string;
      actionAppId?: string;
      action?: NotificationAction;
      toastDuration?: number;
    }
  ) =>
    notificationStore.addNotification(
      {
        title,
        message,
        severity: 'error',
        category: extra?.category || 'SECURITY_AUDIT',
        traceId: extra?.traceId,
        actionLabel: extra?.actionLabel,
        actionViewMode: extra?.actionViewMode,
        actionAppId: extra?.actionAppId,
      },
      { action: extra?.action, toastDuration: extra?.toastDuration }
    ),

  warning: (
    title: string,
    message: string,
    extra?: {
      category?: NotificationCategory;
      traceId?: string;
      actionLabel?: string;
      actionViewMode?: string;
      actionAppId?: string;
      action?: NotificationAction;
      toastDuration?: number;
    }
  ) =>
    notificationStore.addNotification(
      {
        title,
        message,
        severity: 'warning',
        category: extra?.category || 'QUOTA_CAPACITY',
        traceId: extra?.traceId,
        actionLabel: extra?.actionLabel,
        actionViewMode: extra?.actionViewMode,
        actionAppId: extra?.actionAppId,
      },
      { action: extra?.action, toastDuration: extra?.toastDuration }
    ),

  info: (
    title: string,
    message: string,
    extra?: {
      category?: NotificationCategory;
      traceId?: string;
      actionLabel?: string;
      actionViewMode?: string;
      actionAppId?: string;
      action?: NotificationAction;
      toastDuration?: number;
    }
  ) =>
    notificationStore.addNotification(
      {
        title,
        message,
        severity: 'info',
        category: extra?.category || 'SYSTEM_PROBE',
        traceId: extra?.traceId,
        actionLabel: extra?.actionLabel,
        actionViewMode: extra?.actionViewMode,
        actionAppId: extra?.actionAppId,
      },
      { action: extra?.action, toastDuration: extra?.toastDuration }
    ),
};
