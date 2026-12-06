import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Copy,
  Cpu,
  Database,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import { CobaltAsciiField } from './ui/CobaltAsciiField';
import type {
  SaaSPlanTier,
  PublicSaaSUser,
  SaaSAuditEvent,
  SaaSOrgMember,
  SaaSOrgRole,
} from '../engine/saasTenantEngine';
import type {
  RumDashboardAggregation,
  SuperAdminAuthPosture,
  VerboseLogEntry,
  VerboseLogLevel,
  VerboseLogSubsystem,
} from '../engine/superAdminEngine';
import {
  buildCompactPageWindow,
  classifyOrgQuotaHealth,
  paginateArray,
  queryPaginatedOrganizations,
  queryPaginatedUsers,
  searchTypeaheadOrgs,
  searchTypeaheadUsers,
  type OrgAllocationFilter,
  type OrgPlanFilter,
  type OrgQuotaHealthFilter,
  type OrgSortField,
  type SortDirection,
  type UserAllocationFilter,
  type UserSortField,
  type UserStatusFilter,
} from '../engine/scalePaginationEngine';

type SuperAdminTab = 'orgs' | 'users' | 'rum' | 'logs';

interface SuperAdminOrgRow {
  orgId: string;
  slug: string;
  name: string;
  planTier: SaaSPlanTier;
  ownerId: string;
  isUnassigned?: boolean;
  members?: SaaSOrgMember[];
  namespaceUrn: string;
  propertiesCount: number;
  runsStoredCount: number;
  blockedActionsCount: number;
  ledgerDepth: number;
  ledgerIntegrityValid: boolean;
  propertyIds: string[];
  quotas: {
    maxProperties: number;
    maxDailyRuns: number;
    maxMonthlyAiEvaluations: number;
    runsUsedToday: number;
    aiEvaluationsUsedMonth: number;
  };
  updatedAt: string;
}

interface SuperAdminUserAllocatedOrg {
  orgId: string;
  name: string;
  orgName?: string;
  slug: string;
  orgSlug?: string;
  planTier: SaaSPlanTier;
  role: SaaSOrgRole;
  isOwner: boolean;
}

interface SuperAdminUserRow extends PublicSaaSUser {
  allocatedOrgs?: SuperAdminUserAllocatedOrg[];
}

interface SuperAdminOverviewPayload {
  generatedAt: string;
  posture: SuperAdminAuthPosture;
  organizations: SuperAdminOrgRow[];
  users: SuperAdminUserRow[];
  rum: RumDashboardAggregation;
  logs: VerboseLogEntry[];
  auditLogs: SaaSAuditEvent[];
  systemMetrics: {
    uptimeSec: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    loadAvg1m: number;
    activeSaaSSessions: number;
    totalOrganizations: number;
    totalUsers: number;
    totalMonitoredProperties: number;
    totalRunsUsedToday: number;
    totalAiEvaluationsMonth: number;
    costGateShortCircuitPct: number;
  };
}

/**
 * Dedicated Apache ECharts 6 canvas wrapper for Real User Monitoring (RUM) telemetry.
 */
const RumEChartCanvas: React.FC<{
  option: echarts.EChartsCoreOption;
  heightPx?: number;
  testId?: string;
}> = ({ option, heightPx = 260, testId }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const instance = echarts.init(containerRef.current);
    chartRef.current = instance;

    const handleResize = () => {
      instance.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (chartRef.current) {
      chartRef.current.setOption(option, { notMerge: true });
    }
  }, [option]);

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      style={{ height: `${heightPx}px` }}
      className="w-full"
    />
  );
};

export const SuperAdminControlPlaneView: React.FC = () => {
  // In-memory Bearer token only (never persisted to localStorage/sessionStorage per securecoder rules)
  const [bearerToken, setBearerToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('superadmin');
  const [posture, setPosture] = useState<SuperAdminAuthPosture | null>(null);
  const [postureLoading, setPostureLoading] = useState<boolean>(true);

  // Login / First-Run Claim form state
  const [inputUsername, setInputUsername] = useState<string>('superadmin');
  const [inputPassword, setInputPassword] = useState<string>('');
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Control plane tabs & data state
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('orgs');
  const [overview, setOverview] = useState<SuperAdminOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(false);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [confirmFactoryReset, setConfirmFactoryReset] = useState<boolean>(false);

  // Create org form (defaults to 'unassigned' so 0 existing users see it until allocated)
  const [newOrgName, setNewOrgName] = useState<string>('');
  const [newOrgPlan, setNewOrgPlan] = useState<SaaSPlanTier>('PRO');
  const [newOrgOwnerUserId, setNewOrgOwnerUserId] = useState<string>('unassigned');

  // Per-org allocation, ownership transfer, and clone draft maps
  const [allocateUserByOrg, setAllocateUserByOrg] = useState<Record<string, string>>({});
  const [allocateRoleByOrg, setAllocateRoleByOrg] = useState<Record<string, SaaSOrgRole>>({});
  const [transferTargetByOrg, setTransferTargetByOrg] = useState<Record<string, string>>({});
  const [transferDispositionByOrg, setTransferDispositionByOrg] = useState<
    Record<string, 'DEMOTE_TO_ADMIN' | 'REMOVE_ACCESS'>
  >({});
  const [cloneNameByOrg, setCloneNameByOrg] = useState<Record<string, string>>({});
  const [cloneModeByOrg, setCloneModeByOrg] = useState<
    Record<string, 'UNASSIGNED' | 'SAME_MEMBERS' | 'SPECIFIC_USER'>
  >({});
  const [cloneTargetUserByOrg, setCloneTargetUserByOrg] = useState<Record<string, string>>({});

  // Create user form & per-user org allocation / password reset draft maps
  const [newUserEmail, setNewUserEmail] = useState<string>('');
  const [newUserHandle, setNewUserHandle] = useState<string>('');
  const [newUserDisplayName, setNewUserDisplayName] = useState<string>('');
  const [newUserAllocateOrgId, setNewUserAllocateOrgId] = useState<string>('unassigned');
  const [newUserAllocateRole, setNewUserAllocateRole] = useState<SaaSOrgRole>('OWNER');
  const [userAllocateOrgByUser, setUserAllocateOrgByUser] = useState<Record<string, string>>({});
  const [userAllocateRoleByUser, setUserAllocateRoleByUser] = useState<
    Record<string, SaaSOrgRole>
  >({});
  const [passwordDraftByUser, setPasswordDraftByUser] = useState<Record<string, string>>({});

  // Verbose log filters & pagination
  const [logLevelFilter, setLogLevelFilter] = useState<VerboseLogLevel | 'ALL'>('ALL');
  const [logSubsystemFilter, setLogSubsystemFilter] = useState<VerboseLogSubsystem | 'ALL'>('ALL');
  const [logOrgFilter, setLogOrgFilter] = useState<string>('ALL');
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');
  const [logPage, setLogPage] = useState<number>(1);
  const [logPageSize, setLogPageSize] = useState<number>(25);
  const [autoPollLogs, setAutoPollLogs] = useState<boolean>(true);
  const [openMetricsPreview, setOpenMetricsPreview] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // High-Scale Organization Directory Search, Facets, Sort, Pagination, Bulk & Bounded Typeahead
  const [orgSearchQuery, setOrgSearchQuery] = useState<string>('');
  const [orgPlanFilter, setOrgPlanFilter] = useState<OrgPlanFilter>('ALL');
  const [orgAllocationFilter, setOrgAllocationFilter] = useState<OrgAllocationFilter>('ALL');
  const [orgHealthFilter, setOrgHealthFilter] = useState<OrgQuotaHealthFilter>('ALL');
  const [orgSortBy, setOrgSortBy] = useState<OrgSortField>('NAME');
  const [orgSortDir, setOrgSortDir] = useState<SortDirection>('asc');
  const [orgPage, setOrgPage] = useState<number>(1);
  const [orgPageSize, setOrgPageSize] = useState<number>(25);
  const [selectedOrgIds, setSelectedOrgIds] = useState<Set<string>>(() => new Set());
  const [bulkOrgPlanDraft, setBulkOrgPlanDraft] = useState<SaaSPlanTier>('ENTERPRISE');
  const [expandedOrgMembersMap, setExpandedOrgMembersMap] = useState<Record<string, boolean>>({});
  const [userTypeaheadQuery, setUserTypeaheadQuery] = useState<string>('');

  // High-Scale User Directory Search, Facets, Sort, Pagination, Bulk & Bounded Typeahead
  const [userSearchQuery, setUserSearchQuery] = useState<string>('');
  const [userStatusFilter, setUserStatusFilter] = useState<UserStatusFilter>('ALL');
  const [userAllocationFilter, setUserAllocationFilter] = useState<UserAllocationFilter>('ALL');
  const [userSortBy, setUserSortBy] = useState<UserSortField>('HANDLE');
  const [userSortDir, setUserSortDir] = useState<SortDirection>('asc');
  const [userPage, setUserPage] = useState<number>(1);
  const [userPageSize, setUserPageSize] = useState<number>(25);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(() => new Set());
  const [bulkUserTargetOrgId, setBulkUserTargetOrgId] = useState<string>('');
  const [bulkUserTargetRole, setBulkUserTargetRole] = useState<SaaSOrgRole>('ADMIN');
  const [expandedUserOrgsMap, setExpandedUserOrgsMap] = useState<Record<string, boolean>>({});
  const [orgTypeaheadQuery, setOrgTypeaheadQuery] = useState<string>('');

  const fetchAuthPosture = useCallback(async () => {
    setPostureLoading(true);
    try {
      const res = await fetch('/api/v1/superadmin/auth/posture');
      if (res.ok) {
        const data = (await res.json()) as SuperAdminAuthPosture;
        setPosture(data);
        if (data.expectedUsernameHint) {
          setInputUsername(data.expectedUsernameHint);
        }
      }
    } catch {
      // ignore transient network error
    } finally {
      setPostureLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedTheme =
      typeof window !== 'undefined' ? window.localStorage.getItem('sc-theme') : null;
    if (savedTheme === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
    void fetchAuthPosture();
  }, [fetchAuthPosture]);

  const fetchOverview = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? bearerToken;
      if (!token) return;
      setLoadingOverview(true);
      try {
        const res = await fetch('/api/v1/superadmin/overview', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (res.status === 401) {
          setBearerToken(null);
          toast.error('Super-Admin session expired or revoked.');
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as SuperAdminOverviewPayload;
          setOverview(data);
        }
      } catch {
        // non-fatal
      } finally {
        setLoadingOverview(false);
      }
    },
    [bearerToken]
  );

  const fetchPrometheusScrape = useCallback(async () => {
    try {
      const res = await fetch('/metrics');
      if (res.ok) {
        const text = await res.text();
        setOpenMetricsPreview(text.slice(0, 4200));
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    if (!bearerToken) return;
    void fetchOverview(bearerToken);
    void fetchPrometheusScrape();
  }, [bearerToken, fetchOverview, fetchPrometheusScrape]);

  useEffect(() => {
    if (!bearerToken || !autoPollLogs) return;
    const interval = setInterval(() => {
      void fetchOverview(bearerToken);
    }, 5000);
    return () => clearInterval(interval);
  }, [bearerToken, autoPollLogs, fetchOverview]);

  const handleClaimFirstRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/v1/superadmin/auth/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: inputUsername.trim(),
          password: inputPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.token) {
        setAuthError(data.error || 'Failed to claim Super-Admin credentials.');
        toast.error(data.error || 'Failed to claim Super-Admin credentials.');
        return;
      }
      setBearerToken(data.token);
      setAdminUsername(data.username || inputUsername.trim());
      if (data.posture) setPosture(data.posture);
      setInputPassword('');
      toast.success(`Claimed and locked Super-Admin credentials for ${data.username}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Claim request failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/v1/superadmin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: inputUsername.trim(),
          password: inputPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.authenticated || !data.token) {
        setAuthError(data.error || 'Invalid Super-Admin username or password.');
        toast.error(data.error || 'Invalid Super-Admin username or password.');
        return;
      }
      setBearerToken(data.token);
      setAdminUsername(data.username || inputUsername.trim());
      if (data.posture) setPosture(data.posture);
      setInputPassword('');
      toast.success(`Authenticated as Super-Admin (${data.username})`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Super-Admin sign-in failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (bearerToken) {
      await fetch('/api/v1/superadmin/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearerToken}` },
      }).catch(() => undefined);
    }
    setBearerToken(null);
    setOverview(null);
    toast.success('Signed out of Super-Admin Control Plane.');
  };

  const runAdminMutation = async (
    busyKey: string,
    path: string,
    options?: { method?: 'POST' | 'DELETE'; body?: Record<string, unknown> },
    successMsg?: string
  ) => {
    if (!bearerToken) return;
    setActionBusyKey(busyKey);
    try {
      const res = await fetch(path, {
        method: options?.method || 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: options?.body ? JSON.stringify(options.body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || data.message || `Operation failed (HTTP ${res.status})`);
        return;
      }
      if (successMsg) toast.success(successMsg);
      await fetchOverview(bearerToken);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Admin mutation failed');
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleCreateOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) {
      toast.error('Enter an organization name.');
      return;
    }
    const targetOwner = newOrgOwnerUserId || 'unassigned';
    await runAdminMutation(
      'create-org',
      '/api/v1/superadmin/orgs',
      {
        body: {
          name: newOrgName.trim(),
          planTier: newOrgPlan,
          ownerUserId: targetOwner,
        },
      },
      targetOwner === 'unassigned'
        ? `Provisioned unallocated organization "${newOrgName.trim()}" (${newOrgPlan} · 0 users assigned)`
        : `Provisioned organization "${newOrgName.trim()}" (${newOrgPlan}) and allocated to ${targetOwner}`
    );
    setNewOrgName('');
    setNewOrgOwnerUserId('unassigned');
  };

  const handleProvisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserEmail.trim() || !newUserEmail.includes('@')) {
      toast.error('Enter a valid work email address.');
      return;
    }
    await runAdminMutation(
      'provision-user',
      '/api/v1/superadmin/users',
      {
        body: {
          email: newUserEmail.trim(),
          handle: newUserHandle.trim() || undefined,
          displayName: newUserDisplayName.trim() || undefined,
          allocateOrgId: newUserAllocateOrgId,
          allocateRole: newUserAllocateRole,
        },
      },
      `Provisioned SaaS user "${newUserEmail.trim()}"`
    );
    setNewUserEmail('');
    setNewUserHandle('');
    setNewUserDisplayName('');
    setNewUserAllocateOrgId('unassigned');
  };

  const handleEmitLiveRumSample = async () => {
    setActionBusyKey('emit-rum');
    try {
      await fetch('/api/v1/rum/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: `sess-admin-${Date.now().toString().slice(-4)}`,
          orgId: overview?.organizations[0]?.orgId || 'org-global-edge',
          userId: adminUsername,
          route: '2. Compare',
          eventType: 'web-vital',
          lcpMs: Math.round(920 + Math.random() * 480),
          inpMs: Math.round(32 + Math.random() * 44),
          clsScore: Number((0.01 + Math.random() * 0.03).toFixed(3)),
          fcpMs: Math.round(410 + Math.random() * 210),
          ttfbMs: Math.round(85 + Math.random() * 65),
          popCode: 'IAD',
          viewport: `${window.innerWidth}x${window.innerHeight}`,
        }),
      });
      toast.success('Ingested live Real User Monitoring Core Web Vitals sample.');
      await fetchOverview(bearerToken);
    } finally {
      setActionBusyKey(null);
    }
  };

  const filteredLogs = useMemo(() => {
    const all = overview?.logs || [];
    const q = logSearchQuery.trim().toLowerCase();
    return all.filter((entry) => {
      if (logLevelFilter !== 'ALL' && entry.level !== logLevelFilter) return false;
      if (logSubsystemFilter !== 'ALL' && entry.subsystem !== logSubsystemFilter) return false;
      if (logOrgFilter !== 'ALL' && entry.orgId.toLowerCase() !== logOrgFilter.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${entry.traceId} ${entry.level} ${entry.subsystem} ${entry.orgId} ${entry.userId} ${entry.method || ''} ${entry.path || ''} ${entry.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview?.logs, logLevelFilter, logSubsystemFilter, logOrgFilter, logSearchQuery]);

  const rumTimeSeriesOption = useMemo<echarts.EChartsCoreOption>(() => {
    const series = overview?.rum.timeSeries || [];
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        textStyle: { color: '#f8fafc', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
      },
      legend: {
        data: ['LCP p75 (ms)', 'FCP p75 (ms)', 'TTFB p75 (ms)', 'INP p75 (ms)'],
        textStyle: { color: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
        top: 0,
      },
      grid: { left: 48, right: 20, top: 34, bottom: 28 },
      xAxis: {
        type: 'category',
        data: series.map((b) => b.bucketLabel),
        axisLine: { lineStyle: { color: '#334155' } },
        axisLabel: { color: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' },
      },
      yAxis: {
        type: 'value',
        name: 'ms',
        nameTextStyle: { color: '#94a3b8', fontSize: 10 },
        splitLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.14)' } },
        axisLabel: { color: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' },
      },
      series: [
        {
          name: 'LCP p75 (ms)',
          type: 'line',
          smooth: true,
          data: series.map((b) => b.lcpP75Ms),
          itemStyle: { color: '#38bdf8' },
          areaStyle: { color: 'rgba(56, 189, 248, 0.08)' },
        },
        {
          name: 'FCP p75 (ms)',
          type: 'line',
          smooth: true,
          data: series.map((b) => b.fcpP75Ms),
          itemStyle: { color: '#818cf8' },
        },
        {
          name: 'TTFB p75 (ms)',
          type: 'line',
          smooth: true,
          data: series.map((b) => b.ttfbP75Ms),
          itemStyle: { color: '#10b981' },
        },
        {
          name: 'INP p75 (ms)',
          type: 'line',
          smooth: true,
          data: series.map((b) => b.inpP75Ms),
          itemStyle: { color: '#f59e0b' },
        },
      ],
    };
  }, [overview?.rum.timeSeries]);

  const rumRouteChartOption = useMemo<echarts.EChartsCoreOption>(() => {
    const routes = overview?.rum.routeBreakdown || [];
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        textStyle: { color: '#f8fafc', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
      },
      legend: {
        data: ['LCP p75 (ms)', 'TTFB p75 (ms)', 'INP p75 (ms)'],
        textStyle: { color: '#94a3b8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' },
        top: 0,
      },
      grid: { left: 48, right: 20, top: 34, bottom: 28 },
      xAxis: {
        type: 'category',
        data: routes.map((r) => r.route),
        axisLine: { lineStyle: { color: '#334155' } },
        axisLabel: { color: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' },
      },
      yAxis: {
        type: 'value',
        name: 'ms',
        splitLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.14)' } },
        axisLabel: { color: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' },
      },
      series: [
        {
          name: 'LCP p75 (ms)',
          type: 'bar',
          data: routes.map((r) => r.lcpP75Ms),
          itemStyle: { color: '#2563eb' },
        },
        {
          name: 'TTFB p75 (ms)',
          type: 'bar',
          data: routes.map((r) => r.ttfbP75Ms),
          itemStyle: { color: '#10b981' },
        },
        {
          name: 'INP p75 (ms)',
          type: 'bar',
          data: routes.map((r) => r.inpP75Ms),
          itemStyle: { color: '#f59e0b' },
        },
      ],
    };
  }, [overview?.rum.routeBreakdown]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const handleLaunchUsualUiInGodMode = async (preferredOrgId?: string) => {
    if (!bearerToken) return;
    try {
      const resp = await fetch('/api/v1/superadmin/auth/god-mode-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({
          preferredOrgId,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.sessionToken) {
        toast.error(data.error || 'Failed to launch God Mode session');
        return;
      }
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('srg_godmode_launch_token', data.sessionToken);
        if (preferredOrgId) {
          window.sessionStorage.setItem('srg_godmode_launch_org_id', preferredOrgId);
        } else {
          window.sessionStorage.removeItem('srg_godmode_launch_org_id');
        }
        const targetUrl = preferredOrgId
          ? `/?godModeToken=${encodeURIComponent(data.sessionToken)}&godModeOrgId=${encodeURIComponent(preferredOrgId)}`
          : `/?godModeToken=${encodeURIComponent(data.sessionToken)}`;
        window.location.href = targetUrl;
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to open usual UI in God Mode');
    }
  };

  // ============================================================================
  // UNAUTHENTICATED VIEW: SECRET-BACKED SUPER-ADMIN GATE (/super-admin)
  // ============================================================================
  if (!bearerToken) {
    const isClaimMode = Boolean(posture?.requiresFirstRunClaim);
    return (
      <div
        data-testid="superadmin-auth-gate"
        className="relative min-h-screen w-full bg-[var(--sc-bg)] text-[var(--sc-ink)] flex flex-col justify-between overflow-hidden"
      >
        <Toaster position="top-right" richColors closeButton />
        <CobaltAsciiField className="pointer-events-none fixed inset-0 opacity-65" />

        <header className="relative z-10 border-b border-[var(--sc-hairline-strong)] bg-[var(--sc-surface)]/90 backdrop-blur-md px-6 h-12 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-primary" />
            <span className="font-display text-sm font-bold tracking-tight">
              Release Gate · Super-Admin Control Plane
            </span>
            <span className="sc-badge bg-primary/15 text-primary font-mono text-[10px]">
              /super-admin
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
            <span>
              Auth Source:{' '}
              <strong className="text-foreground">
                {posture?.configuredViaEnv
                  ? 'ENV SECRETS (SAAS_ADMIN_USERNAME / SAAS_ADMIN_PASSWORD)'
                  : posture?.claimedOnServer
                    ? 'CLAIMED SCRYPT STORE'
                    : 'FIRST-RUN CLAIM REQUIRED'}
              </strong>
            </span>
          </div>
        </header>

        <main className="relative z-10 flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md border border-[var(--sc-hairline-strong)] bg-[var(--sc-surface)]/95 backdrop-blur-md divide-y divide-[var(--sc-hairline)]">
            <div className="p-5 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-primary">
                <span>01. SUPER-ADMIN CREDENTIAL GATE</span>
                <span>HMAC-SHA256 BEARER</span>
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
                {isClaimMode
                  ? 'Claim First-Run Super-Admin Credentials'
                  : 'Super-Admin Control Plane Sign In'}
              </h1>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isClaimMode
                  ? 'SAAS_ADMIN_PASSWORD is not set in environment secrets yet. Claim and lock your Super-Admin credentials below (hashed via scrypt on the server), or configure SAAS_ADMIN_USERNAME and SAAS_ADMIN_PASSWORD in Secrets.'
                  : 'Enter the Super-Admin username and password configured in your server secrets to manage all tenant organizations, quota resets, Real User Monitoring (RUM), and verbose logs.'}
              </p>
            </div>

            {postureLoading ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-muted-foreground font-mono">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Checking server secret posture…</span>
              </div>
            ) : (
              <form
                onSubmit={isClaimMode ? handleClaimFirstRun : handleLogin}
                data-testid={isClaimMode ? 'superadmin-claim-form' : 'superadmin-login-form'}
                className="p-5 space-y-3.5"
              >
                <div>
                  <label
                    htmlFor="superadmin-username-input"
                    className="block text-xs font-medium text-foreground mb-1"
                  >
                    Super-Admin Username
                  </label>
                  <input
                    id="superadmin-username-input"
                    type="text"
                    value={inputUsername}
                    onChange={(e) => setInputUsername(e.target.value)}
                    placeholder="superadmin"
                    data-testid="superadmin-username-input"
                    className="studio-input h-9 w-full px-3 text-xs font-mono text-foreground"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="superadmin-password-input"
                    className="block text-xs font-medium text-foreground mb-1"
                  >
                    Super-Admin Password (from Secrets)
                  </label>
                  <input
                    id="superadmin-password-input"
                    type="password"
                    value={inputPassword}
                    onChange={(e) => setInputPassword(e.target.value)}
                    placeholder={isClaimMode ? 'Minimum 8 characters' : 'Enter secret password'}
                    data-testid="superadmin-password-input"
                    className="studio-input h-9 w-full px-3 text-xs font-mono text-foreground"
                    required
                  />
                </div>

                {authError && (
                  <div
                    data-testid="superadmin-auth-error"
                    className="border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-mono"
                  >
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  data-testid="superadmin-submit-btn"
                  className="sc-btn sc-btn-primary h-10 w-full text-xs"
                >
                  {authBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isClaimMode
                      ? 'Claim & Lock Super-Admin Credentials'
                      : 'Unlock Super-Admin Control Plane'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>
            )}

            <div className="px-5 py-3 bg-[var(--sc-surface-soft)]/50 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
              <span>Zero-Storage In-Memory Bearer Token</span>
              <span>scrypt + timingSafeEqual</span>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATED VIEW: DEDICATED SUPER-ADMIN CONTROL PLANE (/super-admin)
  // ============================================================================
  const orgs = overview?.organizations || [];
  const users = overview?.users || [];
  const rum = overview?.rum;
  const sys = overview?.systemMetrics;

  return (
    <div
      data-testid="superadmin-control-plane"
      className="min-h-screen w-full bg-[var(--sc-bg)] text-[var(--sc-ink)] flex flex-col"
    >
      <Toaster position="top-right" richColors closeButton />

      {/* Row 1: Super-Admin Top Bar */}
      <header className="sc-toolbar border-b border-[var(--sc-hairline-strong)] bg-[var(--sc-surface)]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
          <h1 className="font-display text-sm font-bold tracking-tight text-foreground">
            SaaS Super-Admin Control Plane
          </h1>
          <span className="sc-badge bg-primary/15 text-primary font-mono text-[10px]">
            /super-admin
          </span>
          <span className="sc-badge bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px]">
            {overview?.posture.configuredViaEnv ? 'ENV SECRETS' : 'SCRYPT CLAIMED'} · {adminUsername}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="superadmin-open-god-mode-ui-btn"
            onClick={() => handleLaunchUsualUiInGodMode()}
            className="sc-btn sc-btn-sm sc-btn-accent"
            title="Launch the usual SaaS UI in God Mode with visibility across all organizations (allocated & unassigned)"
          >
            <ShieldCheck className="h-3 w-3" />
            <span>Open Usual UI (God Mode)</span>
          </button>

          <button
            type="button"
            data-testid="superadmin-refresh-btn"
            onClick={() => {
              void fetchOverview(bearerToken);
              void fetchPrometheusScrape();
            }}
            disabled={loadingOverview}
            className="sc-btn sc-btn-sm sc-btn-secondary"
          >
            <RefreshCw className={`h-3 w-3 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            data-testid="superadmin-seed-scale-btn"
            disabled={actionBusyKey === 'seed-scale'}
            onClick={() =>
              runAdminMutation(
                'seed-scale',
                '/api/v1/superadmin/platform/seed-scale',
                { body: { orgCount: 120, userCount: 600 } },
                'Seeded +120 tenant organizations and +600 SaaS users for high-scale verification.'
              )
            }
            className="sc-btn sc-btn-sm sc-btn-secondary"
            title="Seed +120 organizations and +600 users to benchmark high-scale pagination, faceted filtering, bounded typeahead, and bulk actions"
          >
            <Plus className="h-3 w-3 text-primary" />
            <span>Seed Scale (+120 Orgs / +600 Users)</span>
          </button>

          <button
            type="button"
            data-testid="superadmin-reset-all-quotas-btn"
            disabled={actionBusyKey === 'reset-all-quotas'}
            onClick={() =>
              runAdminMutation(
                'reset-all-quotas',
                '/api/v1/superadmin/platform/reset-all-quotas',
                {},
                'Reset daily runs and monthly VLM counters across all organizations.'
              )
            }
            className="sc-btn sc-btn-sm sc-btn-secondary"
          >
            <RotateCcw className="h-3 w-3 text-primary" />
            <span>Reset All Org Quotas</span>
          </button>

          {!confirmFactoryReset ? (
            <button
              type="button"
              data-testid="superadmin-factory-reset-trigger-btn"
              onClick={() => setConfirmFactoryReset(true)}
              className="sc-btn sc-btn-sm sc-btn-secondary text-rose-600 dark:text-rose-400"
            >
              <AlertTriangle className="h-3 w-3" />
              <span>Factory Reset Platform</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 rounded-md">
              <span className="font-mono text-[10px] text-rose-400">Confirm full reset?</span>
              <button
                type="button"
                data-testid="superadmin-factory-reset-confirm-btn"
                onClick={async () => {
                  setConfirmFactoryReset(false);
                  await runAdminMutation(
                    'factory-reset',
                    '/api/v1/superadmin/platform/factory-reset',
                    {},
                    'Platform restored to clean factory seed state.'
                  );
                }}
                className="sc-btn sc-btn-sm bg-rose-600 text-white px-2 h-6 text-[11px]"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmFactoryReset(false)}
                className="sc-btn sc-btn-sm sc-btn-ghost px-1.5 h-6 text-[11px]"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="superadmin-logout-btn"
            onClick={handleLogout}
            className="sc-btn sc-btn-sm sc-btn-secondary"
          >
            <LogOut className="h-3 w-3" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Row 2: Unified Subtoolbar Navigation */}
      <div className="sc-subtoolbar py-0">
        <div
          role="tablist"
          aria-label="Super-Admin Control Plane sections"
          className="flex items-center gap-5 h-10 overflow-x-auto"
        >
          {(
            [
              {
                id: 'orgs',
                label: '1. Organizations & Resets',
                count: orgs.length,
                icon: Building2,
              },
              {
                id: 'users',
                label: '2. Users & Sessions',
                count: users.length,
                icon: Users,
              },
              {
                id: 'rum',
                label: '3. RUM & Web Vitals (ECharts)',
                count: rum?.totalSamples || 0,
                icon: Activity,
              },
              {
                id: 'logs',
                label: '4. Verbose Logs & Metrics',
                count: overview?.logs.length || 0,
                icon: Terminal,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`superadmin-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'font-semibold text-foreground'
                    : 'font-medium text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-primary" />
                <span>{tab.label}</span>
                <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground font-mono tabular-nums">
                  {tab.count}
                </span>
                {active && (
                  <motion.span
                    layoutId="superadmin-subtab-line"
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          <span>Uptime:</span>
          <span className="font-semibold text-foreground">{sys?.uptimeSec ?? 0}s</span>
          <span>·</span>
          <span>Heap:</span>
          <span className="font-semibold text-primary">
            {sys?.heapUsedMb ?? 0}/{sys?.heapTotalMb ?? 0} MB
          </span>
        </div>
      </div>

      {/* Row 3: 4-Cell Ruled Architectural Ledger Strip (Editorial Numbering 01. .. 04.) */}
      <div
        data-testid="superadmin-architectural-ledger-strip"
        className="shrink-0 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sc-hairline)] border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)] font-mono text-xs tabular-nums"
      >
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            01. Managed Organizations
          </div>
          <div className="font-display text-sm font-bold text-foreground">
            {orgs.length} orgs · {sys?.totalMonitoredProperties ?? 14} monitored properties
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            02. Registered Users &amp; Sessions
          </div>
          <div className="font-display text-sm font-bold text-primary">
            {users.length} users · {sys?.activeSaaSSessions ?? 0} active tokens
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            03. RUM Core Web Vitals
          </div>
          <div className="font-display text-sm font-bold text-emerald-700 dark:text-emerald-400">
            LCP p75 {Math.round(rum?.vitals.lcp.stats.p75 ?? 0)}ms ({rum?.vitals.lcp.rating ?? 'GOOD'}) · Apdex {rum?.apdexScore ?? 1}
          </div>
        </div>
        <div className="px-4 py-2">
          <div className="font-sans text-[11px] text-muted-foreground">
            04. Node Runtime &amp; FinOps Gate
          </div>
          <div className="font-display text-sm font-bold text-foreground">
            RSS {sys?.rssMb ?? 0} MB · {sys?.costGateShortCircuitPct ?? 86.4}% $0 VLM Gate
          </div>
        </div>
      </div>

      {/* Main Workspace Area */}
      <main className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: Organizations, Multi-Tenant Quotas & Resets (High-Scale Paginated & Bounded Typeahead) */}
        {activeTab === 'orgs' && (() => {
          const orgQuery = queryPaginatedOrganizations(orgs, {
            search: orgSearchQuery,
            planFilter: orgPlanFilter,
            allocationFilter: orgAllocationFilter,
            quotaHealthFilter: orgHealthFilter,
            sortBy: orgSortBy,
            sortDir: orgSortDir,
            page: orgPage,
            pageSize: orgPageSize,
          });
          const boundedUsers = searchTypeaheadUsers(users, userTypeaheadQuery, 20);
          const userMap = new Map(users.map((u) => [u.userId, u]));
          const ensureUserInOptions = (selectedId: string) => {
            if (!selectedId || selectedId === 'unassigned') return boundedUsers;
            if (boundedUsers.some((u) => u.userId === selectedId)) return boundedUsers;
            const found = userMap.get(selectedId);
            return found ? [found, ...boundedUsers] : boundedUsers;
          };
          const pageOrgIds = orgQuery.items.map((o) => o.orgId);
          const allPageSelected =
            pageOrgIds.length > 0 && pageOrgIds.every((id) => selectedOrgIds.has(id));
          const pageNumbers = buildCompactPageWindow(orgQuery.page, orgQuery.totalPages);

          return (
            <div data-testid="superadmin-orgs-panel" className="space-y-4">
              {/* Provision New Organization Bar */}
              <form
                onSubmit={handleCreateOrganization}
                className="sc-surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-primary" />
                  <span className="font-semibold text-foreground">
                    Provision New Tenant Organization
                  </span>
                  <span className="text-muted-foreground hidden sm:inline">
                    Defaults to Unassigned Pool (0 users) so existing users never inherit unallocated orgs.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="Organization name (e.g. Acme Global Cloud)"
                    aria-label="New organization name"
                    data-testid="superadmin-new-org-name-input"
                    className="studio-input h-8 w-52 px-2.5 text-xs"
                  />
                  <select
                    value={newOrgPlan}
                    onChange={(e) => setNewOrgPlan(e.target.value as SaaSPlanTier)}
                    aria-label="New organization plan tier"
                    data-testid="superadmin-new-org-plan-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="FREE">FREE · 2 sites / 15 runs</option>
                    <option value="PRO">PRO · 5 sites / 100 runs</option>
                    <option value="ENTERPRISE">ENTERPRISE · 15 sites / 500 runs</option>
                  </select>
                  <input
                    type="text"
                    value={userTypeaheadQuery}
                    onChange={(e) => setUserTypeaheadQuery(e.target.value)}
                    placeholder={`Typeahead filter ${users.length} users (@handle / email)…`}
                    aria-label="Typeahead search users for allocation"
                    data-testid="superadmin-user-typeahead-input"
                    className="studio-input h-8 w-48 px-2.5 text-xs font-mono"
                  />
                  <select
                    value={newOrgOwnerUserId}
                    onChange={(e) => setNewOrgOwnerUserId(e.target.value)}
                    aria-label="Initial organization owner allocation"
                    data-testid="superadmin-create-org-owner-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="unassigned">Unassigned Pool (0 users assigned)</option>
                    {ensureUserInOptions(newOrgOwnerUserId).map((u) => (
                      <option key={u.userId} value={u.userId}>
                        Allocate to @{u.handle} ({u.email})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={actionBusyKey === 'create-org'}
                    data-testid="superadmin-create-org-btn"
                    className="sc-btn sc-btn-sm sc-btn-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Provision Org</span>
                  </button>
                </div>
              </form>

              {/* High-Scale Faceted Search, Filter, Sort & Page Size Command Bar */}
              <div
                data-testid="superadmin-orgs-filter-bar"
                className="sc-surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="text"
                      value={orgSearchQuery}
                      onChange={(e) => {
                        setOrgSearchQuery(e.target.value);
                        setOrgPage(1);
                      }}
                      placeholder={`Search ${orgs.length} orgs by name, slug, ID, owner, or @member…`}
                      aria-label="Search organizations"
                      data-testid="superadmin-orgs-search-input"
                      className="studio-input h-8 w-64 pl-8 pr-2.5 text-xs font-mono"
                    />
                  </div>

                  <select
                    value={orgPlanFilter}
                    onChange={(e) => {
                      setOrgPlanFilter(e.target.value as OrgPlanFilter);
                      setOrgPage(1);
                    }}
                    aria-label="Filter organizations by plan tier"
                    data-testid="superadmin-orgs-plan-filter"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Plans ({orgs.length})</option>
                    <option value="FREE">FREE ({orgQuery.facets.freeCount})</option>
                    <option value="PRO">PRO ({orgQuery.facets.proCount})</option>
                    <option value="ENTERPRISE">ENTERPRISE ({orgQuery.facets.enterpriseCount})</option>
                  </select>

                  <select
                    value={orgAllocationFilter}
                    onChange={(e) => {
                      setOrgAllocationFilter(e.target.value as OrgAllocationFilter);
                      setOrgPage(1);
                    }}
                    aria-label="Filter organizations by allocation status"
                    data-testid="superadmin-orgs-allocation-filter"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Allocations ({orgs.length})</option>
                    <option value="ALLOCATED">Allocated ({orgQuery.facets.allocatedCount})</option>
                    <option value="UNASSIGNED">
                      Unassigned Pool ({orgQuery.facets.unassignedCount})
                    </option>
                  </select>

                  <select
                    value={orgHealthFilter}
                    onChange={(e) => {
                      setOrgHealthFilter(e.target.value as OrgQuotaHealthFilter);
                      setOrgPage(1);
                    }}
                    aria-label="Filter organizations by quota health"
                    data-testid="superadmin-orgs-health-filter"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Quota Health</option>
                    <option value="AT_LIMIT">At Limit 100% ({orgQuery.facets.atLimitCount})</option>
                    <option value="WARNING">Warning ≥80% ({orgQuery.facets.warningCount})</option>
                    <option value="HEALTHY">Healthy &lt;80% ({orgQuery.facets.healthyCount})</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={orgSortBy}
                    onChange={(e) => setOrgSortBy(e.target.value as OrgSortField)}
                    aria-label="Sort organizations by"
                    data-testid="superadmin-orgs-sort-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="NAME">Sort: Name</option>
                    <option value="MEMBERS_COUNT">Sort: Members</option>
                    <option value="RUNS_USED">Sort: Daily Runs Used</option>
                    <option value="PLAN_TIER">Sort: Plan Tier</option>
                    <option value="SITES_COUNT">Sort: Monitored Sites</option>
                  </select>

                  <button
                    type="button"
                    data-testid="superadmin-orgs-sort-dir-btn"
                    onClick={() => setOrgSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    className="sc-btn sc-btn-sm sc-btn-secondary font-mono text-[11px] h-8"
                  >
                    <span>{orgSortDir === 'asc' ? 'ASC ↑' : 'DESC ↓'}</span>
                  </button>

                  <select
                    value={orgPageSize}
                    onChange={(e) => {
                      setOrgPageSize(Number(e.target.value));
                      setOrgPage(1);
                    }}
                    aria-label="Organizations per page"
                    data-testid="superadmin-orgs-pagesize-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
              </div>

              {/* Bulk Multi-Select Organization Action Bar */}
              {selectedOrgIds.size > 0 && (
                <div
                  data-testid="superadmin-orgs-bulk-bar"
                  className="border border-primary/40 bg-primary/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-bold text-primary">
                      {selectedOrgIds.size} organization(s) selected
                    </span>
                    {selectedOrgIds.size < orgQuery.filteredItems && (
                      <button
                        type="button"
                        data-testid="superadmin-orgs-select-all-filtered-btn"
                        onClick={() => {
                          const allFiltered = queryPaginatedOrganizations(orgs, {
                            search: orgSearchQuery,
                            planFilter: orgPlanFilter,
                            allocationFilter: orgAllocationFilter,
                            quotaHealthFilter: orgHealthFilter,
                            page: 1,
                            pageSize: 5000,
                          }).items.map((o) => o.orgId);
                          setSelectedOrgIds(new Set(allFiltered));
                        }}
                        className="text-primary underline cursor-pointer"
                      >
                        Select all {orgQuery.filteredItems} matching orgs
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="superadmin-orgs-bulk-reset-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedOrgIds);
                        await runAdminMutation(
                          'bulk-org-reset',
                          '/api/v1/superadmin/orgs/bulk',
                          { body: { orgIds: ids, action: 'RESET_QUOTAS' } },
                          `Reset quotas across ${ids.length} selected organization(s).`
                        );
                        setSelectedOrgIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-primary text-[11px] h-7"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Bulk Reset Quotas</span>
                    </button>

                    <select
                      value={bulkOrgPlanDraft}
                      onChange={(e) => setBulkOrgPlanDraft(e.target.value as SaaSPlanTier)}
                      aria-label="Bulk organization plan tier"
                      data-testid="superadmin-orgs-bulk-plan-select"
                      className="studio-input h-7 px-2 text-[11px] font-mono"
                    >
                      <option value="FREE">FREE</option>
                      <option value="PRO">PRO</option>
                      <option value="ENTERPRISE">ENTERPRISE</option>
                    </select>

                    <button
                      type="button"
                      data-testid="superadmin-orgs-bulk-plan-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedOrgIds);
                        await runAdminMutation(
                          'bulk-org-plan',
                          '/api/v1/superadmin/orgs/bulk',
                          {
                            body: {
                              orgIds: ids,
                              action: 'SET_PLAN',
                              planTier: bulkOrgPlanDraft,
                            },
                          },
                          `Updated ${ids.length} organization(s) to ${bulkOrgPlanDraft}.`
                        );
                        setSelectedOrgIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                    >
                      <span>Bulk Set Plan</span>
                    </button>

                    <button
                      type="button"
                      data-testid="superadmin-orgs-bulk-unassign-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedOrgIds);
                        await runAdminMutation(
                          'bulk-org-unassign',
                          '/api/v1/superadmin/orgs/bulk',
                          { body: { orgIds: ids, action: 'UNASSIGN_ALL' } },
                          `Returned ${ids.length} organization(s) to Unassigned Pool.`
                        );
                        setSelectedOrgIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                    >
                      <span>Bulk Move to Unassigned Pool</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedOrgIds(new Set())}
                      className="sc-btn sc-btn-sm sc-btn-ghost text-[11px] h-7"
                    >
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Organization Inventory, User Allocation, Clone, Ownership Transfer & Reset Matrix Table */}
              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-foreground">
                      Tenant Organization Directory, User Allocation, Clone, Ownership Transfer &amp; Resets
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Paginated O(pageSize) view with bounded O(1) user typeahead ({boundedUsers.length}/{users.length} users in dropdown window).
                    </div>
                  </div>
                  <span
                    data-testid="superadmin-orgs-range-summary"
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    Showing {orgQuery.startIndex}–{orgQuery.endIndex} of {orgQuery.filteredItems} matching ({orgs.length} total · {orgQuery.facets.unassignedCount} unassigned)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/30 font-mono text-[11px] text-muted-foreground">
                        <th className="px-3 py-2.5 w-8">
                          <input
                            type="checkbox"
                            checked={allPageSelected}
                            aria-label="Select all organizations on current page"
                            data-testid="superadmin-orgs-select-page"
                            onChange={(e) => {
                              setSelectedOrgIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) {
                                  pageOrgIds.forEach((id) => next.add(id));
                                } else {
                                  pageOrgIds.forEach((id) => next.delete(id));
                                }
                                return next;
                              });
                            }}
                          />
                        </th>
                        <th className="px-4 py-2.5">Organization / Namespace URN</th>
                        <th className="px-4 py-2.5">Owner &amp; Allocated Users</th>
                        <th className="px-4 py-2.5">Plan &amp; Metering</th>
                        <th className="px-4 py-2.5">Allocate · Transfer · Clone</th>
                        <th className="px-4 py-2.5 text-right">Resets &amp; Lifecycle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sc-hairline)]">
                      {orgQuery.items.map((org) => {
                        const members = org.members || [];
                        const isUnassigned =
                          Boolean(org.isUnassigned) ||
                          !org.ownerId ||
                          org.ownerId === 'unassigned' ||
                          members.length === 0;
                        const defaultCandidateUserId = boundedUsers[0]?.userId || users[0]?.userId || '';
                        const selectedAllocUser =
                          allocateUserByOrg[org.orgId] ?? defaultCandidateUserId;
                        const selectedAllocRole =
                          allocateRoleByOrg[org.orgId] ?? (isUnassigned ? 'OWNER' : 'ADMIN');
                        const selectedTransferTarget =
                          transferTargetByOrg[org.orgId] ?? 'unassigned';
                        const selectedTransferDisposition =
                          transferDispositionByOrg[org.orgId] ?? 'DEMOTE_TO_ADMIN';
                        const draftCloneName =
                          cloneNameByOrg[org.orgId] ?? `${org.name} (Clone)`;
                        const selectedCloneMode = cloneModeByOrg[org.orgId] ?? 'UNASSIGNED';
                        const selectedCloneTargetUser =
                          cloneTargetUserByOrg[org.orgId] ?? defaultCandidateUserId;
                        const isExpandedMembers = Boolean(expandedOrgMembersMap[org.orgId]);
                        const visibleMembers = isExpandedMembers ? members : members.slice(0, 4);
                        const hiddenMemberCount = Math.max(0, members.length - visibleMembers.length);
                        const quotaHealth = classifyOrgQuotaHealth(org);

                        return (
                          <tr
                            key={org.orgId}
                            data-testid={`superadmin-org-row-${org.orgId}`}
                            className="hover:bg-[var(--sc-surface-soft)]/40 align-top"
                          >
                            <td className="px-3 py-3">
                              <input
                                type="checkbox"
                                checked={selectedOrgIds.has(org.orgId)}
                                aria-label={`Select organization ${org.name}`}
                                data-testid={`superadmin-org-select-${org.orgId}`}
                                onChange={(e) => {
                                  setSelectedOrgIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(org.orgId);
                                    else next.delete(org.orgId);
                                    return next;
                                  });
                                }}
                              />
                            </td>

                            {/* Col 1: Org Identity & Ledger */}
                            <td className="px-4 py-3 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground">{org.name}</span>
                                <span
                                  className={`sc-badge font-mono text-[10px] ${
                                    org.ledgerIntegrityValid
                                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-rose-500/10 text-rose-500'
                                  }`}
                                >
                                  {org.ledgerIntegrityValid ? 'SHA256 OK' : 'TAMPERED'} ({org.ledgerDepth})
                                </span>
                                {quotaHealth.status !== 'HEALTHY' && (
                                  <span
                                    className={`sc-badge font-mono text-[10px] ${
                                      quotaHealth.status === 'AT_LIMIT'
                                        ? 'bg-rose-500/15 text-rose-500'
                                        : 'bg-amber-500/15 text-amber-500'
                                    }`}
                                  >
                                    {quotaHealth.status}
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[10px] text-muted-foreground">
                                {org.orgId} · {org.namespaceUrn}
                              </div>
                            </td>

                            {/* Col 2: Owner & Allocated Users (Bounded Chip Rendering) */}
                            <td className="px-4 py-3 space-y-1.5">
                              {isUnassigned ? (
                                <span
                                  data-testid={`superadmin-org-unassigned-badge-${org.orgId}`}
                                  className="sc-badge bg-amber-500/15 text-amber-600 dark:text-amber-400 font-mono text-[10px]"
                                >
                                  UNASSIGNED POOL · 0 USERS
                                </span>
                              ) : (
                                <div className="text-[11px] font-mono text-muted-foreground">
                                  Owner: <strong className="text-foreground">{org.ownerId}</strong> ({members.length} member{members.length === 1 ? '' : 's'})
                                </div>
                              )}
                              {members.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {visibleMembers.map((m) => (
                                    <span
                                      key={m.userId}
                                      data-testid={`superadmin-org-member-chip-${org.orgId}-${m.userId}`}
                                      className="inline-flex items-center gap-1 border border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] px-2 py-0.5 rounded font-mono text-[10px]"
                                    >
                                      <span className="font-semibold text-foreground">
                                        @{m.handle}
                                      </span>
                                      <span className="text-primary">{m.role}</span>
                                      <button
                                        type="button"
                                        title={`Deallocate @${m.handle} from ${org.name}`}
                                        aria-label={`Deallocate ${m.handle} from ${org.name}`}
                                        data-testid={`superadmin-deallocate-${org.orgId}-${m.userId}`}
                                        onClick={() =>
                                          runAdminMutation(
                                            `dealloc-${org.orgId}-${m.userId}`,
                                            `/api/v1/superadmin/orgs/${org.orgId}/members/${encodeURIComponent(m.userId)}`,
                                            { method: 'DELETE' },
                                            `Deallocated @${m.handle} from ${org.name}`
                                          )
                                        }
                                        className="ml-0.5 text-rose-500 hover:text-rose-400 font-bold cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  ))}
                                  {members.length > 4 && (
                                    <button
                                      type="button"
                                      data-testid={`superadmin-org-more-members-${org.orgId}`}
                                      onClick={() =>
                                        setExpandedOrgMembersMap((prev) => ({
                                          ...prev,
                                          [org.orgId]: !prev[org.orgId],
                                        }))
                                      }
                                      className="sc-badge bg-primary/15 text-primary font-mono text-[10px] cursor-pointer"
                                    >
                                      {isExpandedMembers ? 'Show less' : `+${hiddenMemberCount} more`}
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Col 3: Plan Tier & Quotas */}
                            <td className="px-4 py-3 space-y-1.5 font-mono tabular-nums">
                              <select
                                value={org.planTier}
                                aria-label={`Plan tier for ${org.name}`}
                                data-testid={`superadmin-org-plan-${org.orgId}`}
                                onChange={(e) =>
                                  runAdminMutation(
                                    `plan-${org.orgId}`,
                                    `/api/v1/superadmin/orgs/${org.orgId}/plan`,
                                    { body: { planTier: e.target.value } },
                                    `Updated ${org.name} plan tier to ${e.target.value}`
                                  )
                                }
                                className="studio-input h-7 px-2 text-[11px] font-mono font-semibold"
                              >
                                <option value="FREE">FREE</option>
                                <option value="PRO">PRO</option>
                                <option value="ENTERPRISE">ENTERPRISE</option>
                              </select>
                              <div className="text-[10px] text-muted-foreground">
                                Sites: <strong className="text-foreground">{org.propertiesCount}/{org.quotas.maxProperties}</strong> · Runs:{' '}
                                <strong className="text-foreground">{org.quotas.runsUsedToday}/{org.quotas.maxDailyRuns}</strong> · VLM:{' '}
                                <strong className="text-foreground">{org.quotas.aiEvaluationsUsedMonth}/{org.quotas.maxMonthlyAiEvaluations}</strong>
                              </div>
                            </td>

                            {/* Col 4: Allocate User / Transfer Ownership / Clone Org (Bounded O(1) Selectors) */}
                            <td className="px-4 py-3 space-y-2">
                              {/* 4a. Allocate User to Org */}
                              <div className="flex flex-wrap items-center gap-1">
                                <select
                                  value={selectedAllocUser}
                                  aria-label={`Select user to allocate to ${org.name}`}
                                  data-testid={`superadmin-allocate-user-select-${org.orgId}`}
                                  onChange={(e) =>
                                    setAllocateUserByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value,
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  {ensureUserInOptions(selectedAllocUser).map((u) => (
                                    <option key={u.userId} value={u.userId}>
                                      @{u.handle} ({u.email})
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={selectedAllocRole}
                                  aria-label={`Select role for allocation in ${org.name}`}
                                  data-testid={`superadmin-allocate-role-select-${org.orgId}`}
                                  onChange={(e) =>
                                    setAllocateRoleByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value as SaaSOrgRole,
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  <option value="OWNER">OWNER</option>
                                  <option value="ADMIN">ADMIN</option>
                                  <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                                  <option value="VIEWER">VIEWER</option>
                                </select>
                                <button
                                  type="button"
                                  data-testid={`superadmin-allocate-btn-${org.orgId}`}
                                  onClick={() => {
                                    if (!selectedAllocUser) {
                                      toast.error('Select a user to allocate.');
                                      return;
                                    }
                                    void runAdminMutation(
                                      `alloc-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/allocate`,
                                      {
                                        body: {
                                          userId: selectedAllocUser,
                                          role: selectedAllocRole,
                                        },
                                      },
                                      `Allocated ${selectedAllocUser} to ${org.name} as ${selectedAllocRole}`
                                    );
                                  }}
                                  className="sc-btn sc-btn-sm sc-btn-primary text-[11px] h-7"
                                >
                                  <span>Allocate User</span>
                                </button>
                              </div>

                              {/* 4b. Transfer Ownership */}
                              <div className="flex flex-wrap items-center gap-1">
                                <select
                                  value={selectedTransferTarget}
                                  aria-label={`Select target owner for ${org.name}`}
                                  data-testid={`superadmin-transfer-select-${org.orgId}`}
                                  onChange={(e) =>
                                    setTransferTargetByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value,
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  <option value="unassigned">Return to Unassigned Pool</option>
                                  {ensureUserInOptions(selectedTransferTarget).map((u) => (
                                    <option key={u.userId} value={u.userId}>
                                      Transfer Owner → @{u.handle}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={selectedTransferDisposition}
                                  aria-label={`Previous owner disposition for ${org.name}`}
                                  data-testid={`superadmin-transfer-disposition-${org.orgId}`}
                                  onChange={(e) =>
                                    setTransferDispositionByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value as
                                        | 'DEMOTE_TO_ADMIN'
                                        | 'REMOVE_ACCESS',
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  <option value="DEMOTE_TO_ADMIN">Keep Prev Owner as ADMIN</option>
                                  <option value="REMOVE_ACCESS">Remove Prev Owner Access</option>
                                </select>
                                <button
                                  type="button"
                                  data-testid={`superadmin-transfer-btn-${org.orgId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `transfer-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/transfer`,
                                      {
                                        body: {
                                          targetUserId: selectedTransferTarget,
                                          previousOwnerDisposition: selectedTransferDisposition,
                                        },
                                      },
                                      `Transferred ${org.name} ownership to ${selectedTransferTarget}`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                                >
                                  <span>Transfer Owner</span>
                                </button>
                              </div>

                              {/* 4c. Clone Organization */}
                              <div className="flex flex-wrap items-center gap-1">
                                <input
                                  type="text"
                                  value={draftCloneName}
                                  aria-label={`Clone organization name for ${org.name}`}
                                  data-testid={`superadmin-clone-name-input-${org.orgId}`}
                                  onChange={(e) =>
                                    setCloneNameByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value,
                                    }))
                                  }
                                  className="studio-input h-7 w-40 px-2 text-[11px]"
                                />
                                <select
                                  value={selectedCloneMode}
                                  aria-label={`Clone allocation mode for ${org.name}`}
                                  data-testid={`superadmin-clone-mode-select-${org.orgId}`}
                                  onChange={(e) =>
                                    setCloneModeByOrg((prev) => ({
                                      ...prev,
                                      [org.orgId]: e.target.value as
                                        | 'UNASSIGNED'
                                        | 'SAME_MEMBERS'
                                        | 'SPECIFIC_USER',
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  <option value="UNASSIGNED">Clone as Unassigned (0 users)</option>
                                  <option value="SAME_MEMBERS">Clone with Same Members</option>
                                  <option value="SPECIFIC_USER">Clone &amp; Assign to User</option>
                                </select>
                                {selectedCloneMode === 'SPECIFIC_USER' && (
                                  <select
                                    value={selectedCloneTargetUser}
                                    aria-label={`Clone target user for ${org.name}`}
                                    data-testid={`superadmin-clone-user-select-${org.orgId}`}
                                    onChange={(e) =>
                                      setCloneTargetUserByOrg((prev) => ({
                                        ...prev,
                                        [org.orgId]: e.target.value,
                                      }))
                                    }
                                    className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                  >
                                    {ensureUserInOptions(selectedCloneTargetUser).map((u) => (
                                      <option key={u.userId} value={u.userId}>
                                        @{u.handle}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  data-testid={`superadmin-clone-org-btn-${org.orgId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `clone-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/clone`,
                                      {
                                        body: {
                                          newName: draftCloneName,
                                          allocationMode: selectedCloneMode,
                                          targetOwnerUserId:
                                            selectedCloneMode === 'SPECIFIC_USER'
                                              ? selectedCloneTargetUser
                                              : undefined,
                                        },
                                      },
                                      `Cloned ${org.name} → ${draftCloneName} (${selectedCloneMode})`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                                >
                                  <Copy className="h-3 w-3 text-primary" />
                                  <span>Clone Org</span>
                                </button>
                              </div>
                            </td>

                            {/* Col 5: Resets & Delete */}
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  data-testid={`superadmin-org-godmode-${org.orgId}`}
                                  onClick={() => handleLaunchUsualUiInGodMode(org.orgId)}
                                  className="sc-btn sc-btn-sm sc-btn-accent text-[11px]"
                                  title={`Open ${org.name} inside the usual SaaS UI in God Mode`}
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>God Mode UI</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`superadmin-org-reset-quotas-${org.orgId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `reset-quotas-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/reset-quotas`,
                                      {},
                                      `Reset daily runs and monthly VLM counters for ${org.name}`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <RotateCcw className="h-3 w-3 text-primary" />
                                  <span>Reset Quotas</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`superadmin-org-reset-workspace-${org.orgId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `reset-ws-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/reset-workspace`,
                                      {},
                                      `Restored ${org.name} properties, suites, and waivers to factory defaults`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <Database className="h-3 w-3" />
                                  <span>Factory Reset Org</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`superadmin-org-purge-runs-${org.orgId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `purge-${org.orgId}`,
                                      `/api/v1/superadmin/orgs/${org.orgId}/purge-runs`,
                                      {},
                                      `Purged run history for ${org.name}`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <span>Purge Runs ({org.runsStoredCount})</span>
                                </button>

                                {org.orgId !== 'org-global-edge' && (
                                  <button
                                    type="button"
                                    data-testid={`superadmin-org-delete-${org.orgId}`}
                                    onClick={() =>
                                      runAdminMutation(
                                        `del-${org.orgId}`,
                                        `/api/v1/superadmin/orgs/${org.orgId}`,
                                        { method: 'DELETE' },
                                        `Deleted organization ${org.name}`
                                      )
                                    }
                                    className="sc-btn sc-btn-sm sc-btn-ghost text-rose-500"
                                    aria-label={`Delete organization ${org.name}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* High-Scale Organization Pagination Footer */}
                <div
                  data-testid="superadmin-orgs-pagination"
                  className="border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <span className="text-muted-foreground">
                    Page {orgQuery.page} of {orgQuery.totalPages} ({orgQuery.filteredItems} matching · {orgQuery.items.length} rendered in DOM)
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!orgQuery.hasPrevPage}
                      data-testid="superadmin-orgs-page-prev"
                      onClick={() => setOrgPage((p) => Math.max(1, p - 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Prev
                    </button>
                    {pageNumbers.map((num, idx) =>
                      num === '...' ? (
                        <span key={`el-${idx}`} className="px-1.5 text-muted-foreground">
                          …
                        </span>
                      ) : (
                        <button
                          key={num}
                          type="button"
                          data-testid={`superadmin-orgs-page-${num}`}
                          onClick={() => setOrgPage(num)}
                          className={`sc-btn sc-btn-sm h-7 px-2.5 text-[11px] ${
                            num === orgQuery.page ? 'sc-btn-primary' : 'sc-btn-secondary'
                          }`}
                        >
                          {num}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={!orgQuery.hasNextPage}
                      data-testid="superadmin-orgs-page-next"
                      onClick={() => setOrgPage((p) => Math.min(orgQuery.totalPages, p + 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 2: Users, Org Allocation Matrix, Credential Rotation & Session Governance (High-Scale Paginated) */}
        {activeTab === 'users' && (() => {
          const userQuery = queryPaginatedUsers(users, {
            search: userSearchQuery,
            statusFilter: userStatusFilter,
            allocationFilter: userAllocationFilter,
            sortBy: userSortBy,
            sortDir: userSortDir,
            page: userPage,
            pageSize: userPageSize,
          });
          const boundedOrgs = searchTypeaheadOrgs(orgs, orgTypeaheadQuery, 20);
          const orgMap = new Map(orgs.map((o) => [o.orgId, o]));
          const ensureOrgInOptions = (selectedId: string) => {
            if (!selectedId || selectedId === 'unassigned') return boundedOrgs;
            if (boundedOrgs.some((o) => o.orgId === selectedId)) return boundedOrgs;
            const found = orgMap.get(selectedId);
            return found ? [found, ...boundedOrgs] : boundedOrgs;
          };
          const pageUserIds = userQuery.items.map((u) => u.userId);
          const allUsersPageSelected =
            pageUserIds.length > 0 && pageUserIds.every((id) => selectedUserIds.has(id));
          const userPageNumbers = buildCompactPageWindow(userQuery.page, userQuery.totalPages);

          return (
            <div data-testid="superadmin-users-panel" className="space-y-4">
              {/* Provision New SaaS User Bar */}
              <form
                onSubmit={handleProvisionUser}
                data-testid="superadmin-provision-user-form"
                className="sc-surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" />
                  <span className="font-semibold text-foreground">
                    Provision New SaaS User &amp; Optional Org Allocation
                  </span>
                  <span className="text-muted-foreground hidden sm:inline">
                    Users see only the organizations explicitly allocated to them.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="Work email (e.g. priya@acme.io)"
                    aria-label="New user work email"
                    data-testid="superadmin-new-user-email-input"
                    className="studio-input h-8 w-44 px-2.5 text-xs font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={newUserHandle}
                    onChange={(e) => setNewUserHandle(e.target.value)}
                    placeholder="Handle (optional)"
                    aria-label="New user handle"
                    data-testid="superadmin-new-user-handle-input"
                    className="studio-input h-8 w-32 px-2.5 text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={newUserDisplayName}
                    onChange={(e) => setNewUserDisplayName(e.target.value)}
                    placeholder="Full Name (optional)"
                    aria-label="New user display name"
                    data-testid="superadmin-new-user-name-input"
                    className="studio-input h-8 w-36 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    value={orgTypeaheadQuery}
                    onChange={(e) => setOrgTypeaheadQuery(e.target.value)}
                    placeholder={`Typeahead filter ${orgs.length} orgs…`}
                    aria-label="Typeahead search organizations for user allocation"
                    data-testid="superadmin-org-typeahead-input"
                    className="studio-input h-8 w-44 px-2.5 text-xs font-mono"
                  />
                  <select
                    value={newUserAllocateOrgId}
                    onChange={(e) => setNewUserAllocateOrgId(e.target.value)}
                    aria-label="Initial organization allocation for new user"
                    data-testid="superadmin-new-user-org-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="unassigned">No Initial Org (0 orgs)</option>
                    {ensureOrgInOptions(newUserAllocateOrgId).map((o) => (
                      <option key={o.orgId} value={o.orgId}>
                        Allocate → {o.name} ({o.planTier})
                      </option>
                    ))}
                  </select>
                  {newUserAllocateOrgId !== 'unassigned' && (
                    <select
                      value={newUserAllocateRole}
                      onChange={(e) => setNewUserAllocateRole(e.target.value as SaaSOrgRole)}
                      aria-label="Initial role for new user"
                      data-testid="superadmin-new-user-role-select"
                      className="studio-input h-8 px-2 text-xs font-mono"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                      <option value="VIEWER">VIEWER</option>
                    </select>
                  )}
                  <button
                    type="submit"
                    disabled={actionBusyKey === 'provision-user'}
                    data-testid="superadmin-create-user-btn"
                    className="sc-btn sc-btn-sm sc-btn-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Provision User</span>
                  </button>
                </div>
              </form>

              {/* High-Scale User Directory Search, Facets, Sort & Page Size Command Bar */}
              <div
                data-testid="superadmin-users-filter-bar"
                className="sc-surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => {
                        setUserSearchQuery(e.target.value);
                        setUserPage(1);
                      }}
                      placeholder={`Search ${users.length} users by @handle, email, name, or org…`}
                      aria-label="Search users"
                      data-testid="superadmin-users-search-input"
                      className="studio-input h-8 w-64 pl-8 pr-2.5 text-xs font-mono"
                    />
                  </div>

                  <select
                    value={userStatusFilter}
                    onChange={(e) => {
                      setUserStatusFilter(e.target.value as UserStatusFilter);
                      setUserPage(1);
                    }}
                    aria-label="Filter users by status"
                    data-testid="superadmin-users-status-filter"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Statuses ({users.length})</option>
                    <option value="ACTIVE">ACTIVE ({userQuery.facets.activeCount})</option>
                    <option value="SUSPENDED">SUSPENDED ({userQuery.facets.suspendedCount})</option>
                  </select>

                  <select
                    value={userAllocationFilter}
                    onChange={(e) => {
                      setUserAllocationFilter(e.target.value as UserAllocationFilter);
                      setUserPage(1);
                    }}
                    aria-label="Filter users by org allocation"
                    data-testid="superadmin-users-allocation-filter"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Org Allocations ({users.length})</option>
                    <option value="ALLOCATED">
                      Allocated ≥1 Org ({userQuery.facets.allocatedCount})
                    </option>
                    <option value="ORPHANED">
                      0 Allocated Orgs ({userQuery.facets.orphanedCount})
                    </option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={userSortBy}
                    onChange={(e) => setUserSortBy(e.target.value as UserSortField)}
                    aria-label="Sort users by"
                    data-testid="superadmin-users-sort-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="HANDLE">Sort: @Handle</option>
                    <option value="EMAIL">Sort: Work Email</option>
                    <option value="ORGS_COUNT">Sort: Allocated Orgs</option>
                    <option value="STATUS">Sort: Status</option>
                  </select>

                  <button
                    type="button"
                    data-testid="superadmin-users-sort-dir-btn"
                    onClick={() => setUserSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    className="sc-btn sc-btn-sm sc-btn-secondary font-mono text-[11px] h-8"
                  >
                    <span>{userSortDir === 'asc' ? 'ASC ↑' : 'DESC ↓'}</span>
                  </button>

                  <select
                    value={userPageSize}
                    onChange={(e) => {
                      setUserPageSize(Number(e.target.value));
                      setUserPage(1);
                    }}
                    aria-label="Users per page"
                    data-testid="superadmin-users-pagesize-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
              </div>

              {/* Bulk Multi-Select User Action Bar */}
              {selectedUserIds.size > 0 && (
                <div
                  data-testid="superadmin-users-bulk-bar"
                  className="border border-primary/40 bg-primary/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-bold text-primary">
                      {selectedUserIds.size} user(s) selected
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={bulkUserTargetOrgId || boundedOrgs[0]?.orgId || ''}
                      onChange={(e) => setBulkUserTargetOrgId(e.target.value)}
                      aria-label="Target organization for bulk user allocation"
                      data-testid="superadmin-users-bulk-org-select"
                      className="studio-input h-7 px-2 text-[11px] font-mono"
                    >
                      {boundedOrgs.map((o) => (
                        <option key={o.orgId} value={o.orgId}>
                          {o.name} ({o.planTier})
                        </option>
                      ))}
                    </select>

                    <select
                      value={bulkUserTargetRole}
                      onChange={(e) => setBulkUserTargetRole(e.target.value as SaaSOrgRole)}
                      aria-label="Target role for bulk user allocation"
                      data-testid="superadmin-users-bulk-role-select"
                      className="studio-input h-7 px-2 text-[11px] font-mono"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                      <option value="VIEWER">VIEWER</option>
                    </select>

                    <button
                      type="button"
                      data-testid="superadmin-users-bulk-allocate-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedUserIds);
                        const targetOrg = bulkUserTargetOrgId || boundedOrgs[0]?.orgId;
                        if (!targetOrg) return;
                        await runAdminMutation(
                          'bulk-user-alloc',
                          '/api/v1/superadmin/users/bulk',
                          {
                            body: {
                              userIds: ids,
                              action: 'ALLOCATE_TO_ORG',
                              targetOrgId: targetOrg,
                              role: bulkUserTargetRole,
                            },
                          },
                          `Allocated ${ids.length} user(s) to ${targetOrg} as ${bulkUserTargetRole}.`
                        );
                        setSelectedUserIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-primary text-[11px] h-7"
                    >
                      <span>Bulk Allocate to Org</span>
                    </button>

                    <button
                      type="button"
                      data-testid="superadmin-users-bulk-suspend-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedUserIds);
                        await runAdminMutation(
                          'bulk-user-suspend',
                          '/api/v1/superadmin/users/bulk',
                          { body: { userIds: ids, action: 'SUSPENDED' === 'SUSPENDED' ? 'SUSPEND' : 'SUSPEND' } },
                          `Suspended ${ids.length} selected user(s).`
                        );
                        setSelectedUserIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                    >
                      <span>Bulk Suspend</span>
                    </button>

                    <button
                      type="button"
                      data-testid="superadmin-users-bulk-activate-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedUserIds);
                        await runAdminMutation(
                          'bulk-user-activate',
                          '/api/v1/superadmin/users/bulk',
                          { body: { userIds: ids, action: 'ACTIVATE' } },
                          `Activated ${ids.length} selected user(s).`
                        );
                        setSelectedUserIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                    >
                      <span>Bulk Activate</span>
                    </button>

                    <button
                      type="button"
                      data-testid="superadmin-users-bulk-revoke-btn"
                      onClick={async () => {
                        const ids = Array.from(selectedUserIds);
                        await runAdminMutation(
                          'bulk-user-revoke',
                          '/api/v1/superadmin/users/bulk',
                          { body: { userIds: ids, action: 'REVOKE_SESSIONS' } },
                          `Revoked active sessions for ${ids.length} user(s).`
                        );
                        setSelectedUserIds(new Set());
                      }}
                      className="sc-btn sc-btn-sm sc-btn-secondary text-[11px] h-7"
                    >
                      <span>Bulk Revoke Sessions</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedUserIds(new Set())}
                      className="sc-btn sc-btn-sm sc-btn-ghost text-[11px] h-7"
                    >
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-foreground">
                      Global SaaS User Directory, Allocated Organizations, Password Resets &amp; Session Revocation
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Paginated O(pageSize) view with bounded O(1) organization typeahead ({boundedOrgs.length}/{orgs.length} orgs in dropdown window).
                    </div>
                  </div>
                  <span
                    data-testid="superadmin-users-range-summary"
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    Showing {userQuery.startIndex}–{userQuery.endIndex} of {userQuery.filteredItems} matching ({users.length} total users)
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/30 font-mono text-[11px] text-muted-foreground">
                        <th className="px-3 py-2.5 w-8">
                          <input
                            type="checkbox"
                            checked={allUsersPageSelected}
                            aria-label="Select all users on current page"
                            data-testid="superadmin-users-select-page"
                            onChange={(e) => {
                              setSelectedUserIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) {
                                  pageUserIds.forEach((id) => next.add(id));
                                } else {
                                  pageUserIds.forEach((id) => next.delete(id));
                                }
                                return next;
                              });
                            }}
                          />
                        </th>
                        <th className="px-4 py-2.5">User / Handle</th>
                        <th className="px-4 py-2.5">Work Email</th>
                        <th className="px-4 py-2.5">Allocated Organizations &amp; Quick Assign</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Logins</th>
                        <th className="px-4 py-2.5 text-right">Password Reset &amp; Session Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sc-hairline)]">
                      {userQuery.items.map((u) => {
                        const draftPw = passwordDraftByUser[u.userId] || '';
                        const allocatedOrgs = u.allocatedOrgs || [];
                        const defaultOrgId = boundedOrgs[0]?.orgId || orgs[0]?.orgId || '';
                        const selectedOrgToAssign =
                          userAllocateOrgByUser[u.userId] ?? defaultOrgId;
                        const selectedRoleToAssign =
                          userAllocateRoleByUser[u.userId] ?? 'OWNER';
                        const isExpandedOrgs = Boolean(expandedUserOrgsMap[u.userId]);
                        const visibleOrgs = isExpandedOrgs ? allocatedOrgs : allocatedOrgs.slice(0, 4);
                        const hiddenOrgCount = Math.max(0, allocatedOrgs.length - visibleOrgs.length);

                        return (
                          <tr
                            key={u.userId}
                            data-testid={`superadmin-user-row-${u.userId}`}
                            className="hover:bg-[var(--sc-surface-soft)]/40 align-top"
                          >
                            <td className="px-3 py-3">
                              <input
                                type="checkbox"
                                checked={selectedUserIds.has(u.userId)}
                                aria-label={`Select user ${u.handle}`}
                                data-testid={`superadmin-user-select-${u.userId}`}
                                onChange={(e) => {
                                  setSelectedUserIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(u.userId);
                                    else next.delete(u.userId);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-foreground">{u.displayName}</div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {u.userId} (@{u.handle})
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-foreground">
                              {u.email}
                            </td>
                            <td
                              data-testid={`superadmin-user-allocated-orgs-${u.userId}`}
                              className="px-4 py-3 space-y-1.5"
                            >
                              {allocatedOrgs.length === 0 ? (
                                <span className="sc-badge bg-amber-500/15 text-amber-600 dark:text-amber-400 font-mono text-[10px]">
                                  0 ALLOCATED ORGS
                                </span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {visibleOrgs.map((ao) => (
                                    <span
                                      key={ao.orgId}
                                      className="inline-flex items-center gap-1 border border-[var(--sc-hairline-strong)] bg-[var(--sc-surface-soft)] px-2 py-0.5 rounded font-mono text-[10px]"
                                    >
                                      <span className="font-semibold text-foreground">
                                        {ao.orgName}
                                      </span>
                                      <span className="text-muted-foreground">({ao.planTier})</span>
                                      <span className="text-primary">{ao.role}</span>
                                      <button
                                        type="button"
                                        title={`Deallocate @${u.handle} from ${ao.orgName}`}
                                        aria-label={`Deallocate ${u.handle} from ${ao.orgName}`}
                                        onClick={() =>
                                          runAdminMutation(
                                            `user-dealloc-${u.userId}-${ao.orgId}`,
                                            `/api/v1/superadmin/orgs/${ao.orgId}/members/${encodeURIComponent(u.userId)}`,
                                            { method: 'DELETE' },
                                            `Deallocated @${u.handle} from ${ao.orgName}`
                                          )
                                        }
                                        className="ml-0.5 text-rose-500 hover:text-rose-400 font-bold cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  ))}
                                  {allocatedOrgs.length > 4 && (
                                    <button
                                      type="button"
                                      data-testid={`superadmin-user-more-orgs-${u.userId}`}
                                      onClick={() =>
                                        setExpandedUserOrgsMap((prev) => ({
                                          ...prev,
                                          [u.userId]: !prev[u.userId],
                                        }))
                                      }
                                      className="sc-badge bg-primary/15 text-primary font-mono text-[10px] cursor-pointer"
                                    >
                                      {isExpandedOrgs ? 'Show less' : `+${hiddenOrgCount} more`}
                                    </button>
                                  )}
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-1">
                                <select
                                  value={selectedOrgToAssign}
                                  aria-label={`Select organization to allocate to ${u.handle}`}
                                  data-testid={`superadmin-user-allocate-org-select-${u.userId}`}
                                  onChange={(e) =>
                                    setUserAllocateOrgByUser((prev) => ({
                                      ...prev,
                                      [u.userId]: e.target.value,
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  {ensureOrgInOptions(selectedOrgToAssign).map((o) => (
                                    <option key={o.orgId} value={o.orgId}>
                                      {o.name} ({o.isUnassigned ? 'UNASSIGNED' : o.planTier})
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={selectedRoleToAssign}
                                  aria-label={`Select role in organization for ${u.handle}`}
                                  data-testid={`superadmin-user-allocate-role-select-${u.userId}`}
                                  onChange={(e) =>
                                    setUserAllocateRoleByUser((prev) => ({
                                      ...prev,
                                      [u.userId]: e.target.value as SaaSOrgRole,
                                    }))
                                  }
                                  className="studio-input h-7 px-1.5 text-[11px] font-mono"
                                >
                                  <option value="OWNER">OWNER</option>
                                  <option value="ADMIN">ADMIN</option>
                                  <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                                  <option value="VIEWER">VIEWER</option>
                                </select>
                                <button
                                  type="button"
                                  data-testid={`superadmin-user-allocate-org-btn-${u.userId}`}
                                  onClick={() => {
                                    if (!selectedOrgToAssign) return;
                                    void runAdminMutation(
                                      `user-alloc-${u.userId}`,
                                      `/api/v1/superadmin/orgs/${selectedOrgToAssign}/allocate`,
                                      {
                                        body: {
                                          userId: u.userId,
                                          role: selectedRoleToAssign,
                                        },
                                      },
                                      `Allocated @${u.handle} to ${selectedOrgToAssign} as ${selectedRoleToAssign}`
                                    );
                                  }}
                                  className="sc-btn sc-btn-sm sc-btn-primary text-[11px] h-7"
                                >
                                  <span>Assign Org</span>
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`sc-badge font-mono text-[10px] ${
                                  u.status === 'ACTIVE'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-500'
                                }`}
                              >
                                {u.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {u.loginCount}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <input
                                  type="password"
                                  value={draftPw}
                                  onChange={(e) =>
                                    setPasswordDraftByUser((prev) => ({
                                      ...prev,
                                      [u.userId]: e.target.value,
                                    }))
                                  }
                                  placeholder="New password (8+ chars)"
                                  aria-label={`New password for ${u.handle}`}
                                  data-testid={`superadmin-user-pw-input-${u.userId}`}
                                  className="studio-input h-7 w-40 px-2 text-[11px] font-mono"
                                />
                                <button
                                  type="button"
                                  data-testid={`superadmin-user-reset-pw-${u.userId}`}
                                  onClick={async () => {
                                    if (draftPw.length < 8) {
                                      toast.error('Password must be at least 8 characters.');
                                      return;
                                    }
                                    await runAdminMutation(
                                      `pw-${u.userId}`,
                                      `/api/v1/superadmin/users/${u.userId}/reset-password`,
                                      { body: { newPassword: draftPw } },
                                      `Reset password and rotated sessions for ${u.handle}`
                                    );
                                    setPasswordDraftByUser((prev) => ({ ...prev, [u.userId]: '' }));
                                  }}
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <Lock className="h-3 w-3 text-primary" />
                                  <span>Reset Password</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`superadmin-user-revoke-${u.userId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `revoke-${u.userId}`,
                                      `/api/v1/superadmin/users/${u.userId}/revoke-sessions`,
                                      {},
                                      `Revoked active sessions for ${u.handle}`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <span>Revoke Sessions</span>
                                </button>

                                <button
                                  type="button"
                                  data-testid={`superadmin-user-toggle-${u.userId}`}
                                  onClick={() =>
                                    runAdminMutation(
                                      `status-${u.userId}`,
                                      `/api/v1/superadmin/users/${u.userId}/status`,
                                      {
                                        body: {
                                          status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                                        },
                                      },
                                      `Set ${u.handle} status to ${u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'}`
                                    )
                                  }
                                  className="sc-btn sc-btn-sm sc-btn-secondary text-[11px]"
                                >
                                  <span>{u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* High-Scale User Pagination Footer */}
                <div
                  data-testid="superadmin-users-pagination"
                  className="border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <span className="text-muted-foreground">
                    Page {userQuery.page} of {userQuery.totalPages} ({userQuery.filteredItems} matching · {userQuery.items.length} rendered in DOM)
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!userQuery.hasPrevPage}
                      data-testid="superadmin-users-page-prev"
                      onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Prev
                    </button>
                    {userPageNumbers.map((num, idx) =>
                      num === '...' ? (
                        <span key={`uel-${idx}`} className="px-1.5 text-muted-foreground">
                          …
                        </span>
                      ) : (
                        <button
                          key={num}
                          type="button"
                          data-testid={`superadmin-users-page-${num}`}
                          onClick={() => setUserPage(num)}
                          className={`sc-btn sc-btn-sm h-7 px-2.5 text-[11px] ${
                            num === userQuery.page ? 'sc-btn-primary' : 'sc-btn-secondary'
                          }`}
                        >
                          {num}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      disabled={!userQuery.hasNextPage}
                      data-testid="superadmin-users-page-next"
                      onClick={() => setUserPage((p) => Math.min(userQuery.totalPages, p + 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 3: Real User Monitoring (RUM) & Core Web Vitals (Apache ECharts 6) */}
        {activeTab === 'rum' && rum && (
          <div data-testid="superadmin-rum-panel" className="space-y-4">
            {/* RUM Top Controls Bar */}
            <div className="sc-surface-card rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-foreground">
                  Real User Monitoring (RUM) · Google Core Web Vitals &amp; Edge PoP Telemetry
                </div>
                <div className="text-muted-foreground">
                  Live browser PerformanceObserver stream from customer sessions across all 5 views ({rum.totalSamples} samples · {rum.uniqueSessions} sessions · Apdex {rum.apdexScore}).
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="superadmin-emit-rum-sample-btn"
                  onClick={handleEmitLiveRumSample}
                  disabled={actionBusyKey === 'emit-rum'}
                  className="sc-btn sc-btn-sm sc-btn-primary"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Record Live RUM Probe</span>
                </button>
                <button
                  type="button"
                  data-testid="superadmin-reset-rum-btn"
                  onClick={() =>
                    runAdminMutation(
                      'reset-rum',
                      '/api/v1/superadmin/rum/reset',
                      {},
                      'Reset RUM telemetry baseline.'
                    )
                  }
                  className="sc-btn sc-btn-sm sc-btn-secondary"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset RUM Baseline</span>
                </button>
              </div>
            </div>

            {/* 5 Core Web Vitals Scorecard Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const).map((key, idx) => {
                const item = rum.vitals[key];
                const isGood = item.rating === 'GOOD';
                return (
                  <div
                    key={key}
                    data-testid={`superadmin-vital-card-${key}`}
                    className="sc-surface-card rounded-xl p-3.5 flex flex-col justify-between space-y-2 font-mono tabular-nums"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-sans text-muted-foreground">
                        0{idx + 1}. {key.toUpperCase()}
                      </span>
                      <span
                        className={`sc-badge text-[10px] ${
                          isGood
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-500/10 text-amber-500'
                        }`}
                      >
                        {item.rating}
                      </span>
                    </div>
                    <div className="font-display text-lg font-bold text-foreground">
                      p75: {item.unit === 'ms' ? `${Math.round(item.stats.p75)}ms` : item.stats.p75}
                    </div>
                    <div className="text-[10px] text-muted-foreground flex items-center justify-between">
                      <span>
                        p50: {item.unit === 'ms' ? `${Math.round(item.stats.p50)}ms` : item.stats.p50}
                      </span>
                      <span>
                        p95: {item.unit === 'ms' ? `${Math.round(item.stats.p95)}ms` : item.stats.p95}
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {item.goodPct}% Good
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Apache ECharts 6 Visual Telemetry Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="sc-surface-card rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">
                    01. Core Web Vitals p75 Time-Series (Apache ECharts 6)
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    LCP · FCP · TTFB · INP
                  </span>
                </div>
                <RumEChartCanvas
                  option={rumTimeSeriesOption}
                  heightPx={250}
                  testId="superadmin-echarts-timeseries"
                />
              </div>

              <div className="sc-surface-card rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">
                    02. Workspace Route Latency Breakdown (Apache ECharts 6)
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    1. Sites .. 5. About
                  </span>
                </div>
                <RumEChartCanvas
                  option={rumRouteChartOption}
                  heightPx={250}
                  testId="superadmin-echarts-routes"
                />
              </div>
            </div>

            {/* Route & PoP Breakdown Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-4 py-2.5 text-xs font-bold text-foreground">
                  Route-by-Route RUM Apdex &amp; Web Vitals Matrix
                </div>
                <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--sc-hairline)] text-[11px] text-muted-foreground">
                      <th className="px-4 py-2">Route</th>
                      <th className="px-4 py-2 text-right">Views</th>
                      <th className="px-4 py-2 text-right">LCP p75</th>
                      <th className="px-4 py-2 text-right">INP p75</th>
                      <th className="px-4 py-2 text-right">Apdex</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sc-hairline)]">
                    {rum.routeBreakdown.map((r) => (
                      <tr key={r.route}>
                        <td className="px-4 py-2 font-sans font-semibold text-foreground">
                          {r.route}
                        </td>
                        <td className="px-4 py-2 text-right">{r.pageviews}</td>
                        <td className="px-4 py-2 text-right">{r.lcpP75Ms}ms</td>
                        <td className="px-4 py-2 text-right">{r.inpP75Ms}ms</td>
                        <td className="px-4 py-2 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                          {r.apdex}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-4 py-2.5 text-xs font-bold text-foreground">
                  Global Edge PoP Real User Latency Distribution
                </div>
                <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--sc-hairline)] text-[11px] text-muted-foreground">
                      <th className="px-4 py-2">Edge PoP</th>
                      <th className="px-4 py-2 text-right">Samples</th>
                      <th className="px-4 py-2 text-right">TTFB p75</th>
                      <th className="px-4 py-2 text-right">LCP p75</th>
                      <th className="px-4 py-2 text-right">Apdex</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sc-hairline)]">
                    {rum.popBreakdown.map((p) => (
                      <tr key={p.popCode}>
                        <td className="px-4 py-2 font-bold text-primary">{p.popCode}</td>
                        <td className="px-4 py-2 text-right">{p.samples}</td>
                        <td className="px-4 py-2 text-right">{p.ttfbP75Ms}ms</td>
                        <td className="px-4 py-2 text-right">{p.lcpP75Ms}ms</td>
                        <td className="px-4 py-2 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                          {p.apdex}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: Verbose Structured Logging & Prometheus OpenMetrics Console */}
        {activeTab === 'logs' && (() => {
          const paginatedLogs = paginateArray(filteredLogs, logPage, logPageSize);
          const boundedLogOrgs = searchTypeaheadOrgs(orgs, '', 25);
          return (
            <div data-testid="superadmin-logs-panel" className="space-y-4">
              {/* Filter & Stream Control Toolbar */}
              <div className="sc-surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                    <input
                      type="text"
                      value={logSearchQuery}
                      onChange={(e) => {
                        setLogSearchQuery(e.target.value);
                        setLogPage(1);
                      }}
                      placeholder="Filter traceId, path, message…"
                      aria-label="Search verbose logs"
                      data-testid="superadmin-log-search-input"
                      className="studio-input h-8 w-56 pl-8 pr-2.5 text-xs font-mono"
                    />
                  </div>

                  <select
                    value={logLevelFilter}
                    onChange={(e) => {
                      setLogLevelFilter(e.target.value as VerboseLogLevel | 'ALL');
                      setLogPage(1);
                    }}
                    aria-label="Filter by log level"
                    data-testid="superadmin-log-level-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Levels</option>
                    <option value="TRACE">TRACE</option>
                    <option value="DEBUG">DEBUG</option>
                    <option value="INFO">INFO</option>
                    <option value="WARN">WARN</option>
                    <option value="ERROR">ERROR</option>
                    <option value="AUDIT">AUDIT</option>
                  </select>

                  <select
                    value={logSubsystemFilter}
                    onChange={(e) => {
                      setLogSubsystemFilter(e.target.value as VerboseLogSubsystem | 'ALL');
                      setLogPage(1);
                    }}
                    aria-label="Filter by subsystem"
                    data-testid="superadmin-log-subsystem-select"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Subsystems</option>
                    <option value="HTTP">HTTP</option>
                    <option value="AUTH">AUTH</option>
                    <option value="SYNTHETICS">SYNTHETICS</option>
                    <option value="VLM-JUDGE">VLM-JUDGE</option>
                    <option value="MCP-RPC">MCP-RPC</option>
                    <option value="TENANT-QUOTA">TENANT-QUOTA</option>
                    <option value="SUPERADMIN">SUPERADMIN</option>
                    <option value="RUM">RUM</option>
                  </select>

                  <select
                    value={logOrgFilter}
                    onChange={(e) => {
                      setLogOrgFilter(e.target.value);
                      setLogPage(1);
                    }}
                    aria-label="Filter by organization"
                    className="studio-input h-8 px-2 text-xs font-mono"
                  >
                    <option value="ALL">All Organizations</option>
                    <option value="control-plane">control-plane</option>
                    {boundedLogOrgs.map((o) => (
                      <option key={o.orgId} value={o.orgId}>
                        {o.orgId}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAutoPollLogs((prev) => !prev)}
                    className="sc-btn sc-btn-sm sc-btn-secondary font-mono text-[11px]"
                  >
                    <span>Auto-Stream: {autoPollLogs ? 'ON (5s)' : 'PAUSED'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="superadmin-copy-ndjson-btn"
                    onClick={() =>
                      copyText(
                        'ndjson',
                        filteredLogs.map((l) => JSON.stringify(l)).join('\n')
                      )
                    }
                    className="sc-btn sc-btn-sm sc-btn-secondary"
                  >
                    {copiedKey === 'ndjson' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'ndjson' ? 'Copied NDJSON' : 'Copy NDJSON'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="superadmin-clear-logs-btn"
                    onClick={() =>
                      runAdminMutation(
                        'clear-logs',
                        '/api/v1/superadmin/logs/clear',
                        {},
                        'Cleared verbose log ring buffer.'
                      )
                    }
                    className="sc-btn sc-btn-sm sc-btn-secondary text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear Buffer</span>
                  </button>
                </div>
              </div>

              {/* Verbose Log Stream Table */}
              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-5 py-2.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">
                    Structured Verbose Trace Stream (Showing {paginatedLogs.startIndex}–{paginatedLogs.endIndex} of {filteredLogs.length} entries)
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Zero-secret redaction enforced
                  </span>
                </div>

                <div className="max-h-[420px] overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                    <thead className="sticky top-0 bg-[var(--sc-surface)] border-b border-[var(--sc-hairline)] text-[11px] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Timestamp</th>
                        <th className="px-3 py-2">Trace / Span</th>
                        <th className="px-3 py-2">Level</th>
                        <th className="px-3 py-2">Subsystem</th>
                        <th className="px-3 py-2">Org</th>
                        <th className="px-3 py-2">Message &amp; Route</th>
                        <th className="px-3 py-2 text-right">Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sc-hairline)] text-[11px]">
                      {paginatedLogs.items.map((log) => (
                        <tr key={log.id} className="hover:bg-[var(--sc-surface-soft)]/40">
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                            {log.traceId.slice(0, 11)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`sc-badge text-[10px] ${
                                log.level === 'ERROR'
                                  ? 'bg-rose-500/15 text-rose-500'
                                  : log.level === 'WARN'
                                    ? 'bg-amber-500/15 text-amber-500'
                                    : log.level === 'AUDIT'
                                      ? 'bg-primary/15 text-primary'
                                      : 'bg-[var(--sc-surface-soft)] text-foreground'
                              }`}
                            >
                              {log.level}
                            </span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-semibold text-primary">
                            {log.subsystem}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                            {log.orgId}
                          </td>
                          <td className="px-3 py-2 text-foreground">
                            {log.message}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">
                            {log.latencyMs !== undefined ? `${log.latencyMs}ms` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Verbose Logs Pagination Footer */}
                <div
                  data-testid="superadmin-logs-pagination"
                  className="border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <span className="text-muted-foreground">
                    Page {paginatedLogs.page} of {paginatedLogs.totalPages} ({paginatedLogs.totalItems} matching logs)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={logPageSize}
                      onChange={(e) => {
                        setLogPageSize(Number(e.target.value));
                        setLogPage(1);
                      }}
                      aria-label="Verbose logs per page"
                      className="studio-input h-7 px-2 text-[11px] font-mono"
                    >
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                      <option value={100}>100 / page</option>
                    </select>
                    <button
                      type="button"
                      disabled={!paginatedLogs.hasPrevPage}
                      onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={!paginatedLogs.hasNextPage}
                      onClick={() => setLogPage((p) => Math.min(paginatedLogs.totalPages, p + 1))}
                      className="sc-btn sc-btn-sm sc-btn-secondary h-7 px-2 text-[11px]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Prometheus / OpenMetrics Scrape Panel */}
              <div className="sc-surface-card rounded-xl overflow-hidden">
                <div className="border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-5 py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-3.5 w-3.5 text-primary" />
                    <span className="font-bold text-foreground">
                      Live Prometheus &amp; OpenMetrics Scrape (/metrics)
                    </span>
                  </div>
                  <a
                    href="/metrics"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[11px] text-primary hover:underline"
                  >
                    Open Raw /metrics →
                  </a>
                </div>
                <pre
                  data-testid="superadmin-prometheus-preview"
                  className="p-4 max-h-64 overflow-y-auto font-mono text-[11px] text-muted-foreground bg-[var(--sc-surface-soft)]/30"
                >
                  {openMetricsPreview || 'Loading OpenMetrics payload from /metrics…'}
                </pre>
              </div>
            </div>
          );
        })()}
      </main>
    </div>
  );
};
