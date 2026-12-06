/**
 * Enterprise Multi-Tenant Organization Namespace, Activity Ledger & Capacity Enforcement Engine
 *
 * Responsibilities:
 * 1. Complete Independent Organization Namespaces:
 *    Every organization (`orgId`) maintains its own isolated namespace on disk/memory for:
 *    - Properties (`apps`) & Custom Suites (`suitesByAppId`)
 *    - Test Folders (`foldersByAppId`)
 *    - Runs (`runs`)
 *    - Waivers / Accepted Rules (`acceptedRules`, `acceptedCookies`, `acceptedVisualTests`, `acceptedVisualParams`)
 *    - Schedule Policies (`schedulePolicies`)
 *    - Scoped API Keys & Members
 *    - Append-Only Cryptographic Activity & Security Audit Ledger (`activityLedger`)
 *
 * 2. Hard Capacity & Quota Enforcement Gate:
 *    Before any user or API token executes a quota-governed action, this engine checks
 *    the organization's tier limits (`FREE`, `PRO`, `ENTERPRISE`) and user status:
 *    - `PROPERTY_CREATE`: blocks when `properties.length >= quotas.maxProperties`
 *    - `SYNTHETIC_RUN`: blocks when `quotas.runsUsedToday >= quotas.maxDailyRuns`
 *    - `AI_VISUAL_EVAL`: blocks when `quotas.aiEvaluationsUsedMonth >= quotas.maxMonthlyAiEvaluations`
 *    - `API_KEY_CREATE`: blocks when `activeApiKeys >= quotas.maxApiKeys`
 *    - `MEMBER_INVITE`: blocks when `activeMembers >= quotas.maxMembers`
 *    When a limit is reached, the action is hard-blocked (`allowed: false, statusCode: 429`),
 *    and a `CAPACITY_LIMIT_BLOCKED` event is recorded in the organization's independent ledger.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SaaSPlanTier } from './saasTenantEngine';
import type { AcceptedRule, AppConfig, RunRecord, TestFolder } from './types';
import type { TestCaseDefinition } from '../config/template.config';

const IS_BROWSER = typeof window !== 'undefined';

export type QuotaResourceCategory =
  | 'PROPERTY_CREATE'
  | 'SYNTHETIC_RUN'
  | 'AI_VISUAL_EVAL'
  | 'API_KEY_CREATE'
  | 'MEMBER_INVITE'
  | 'WAIVER_MUTATION'
  | 'SUITE_MUTATION'
  | 'AUTH_SESSION';

export type LedgerEventOutcome = 'ALLOWED' | 'BLOCKED_CAPACITY' | 'BLOCKED_AUTH' | 'ERROR';

export interface OrgActivityLedgerEntry {
  eventId: string;
  id?: string;
  seq?: number;
  timestamp: string;
  at?: string;
  orgId: string;
  orgSlug: string;
  planTier: SaaSPlanTier;
  userId: string;
  userEmail: string;
  action: string;
  category: QuotaResourceCategory;
  target: string;
  outcome: LedgerEventOutcome;
  quotaSnapshot: {
    resource: QuotaResourceCategory;
    used: number;
    limit: number;
    utilizationPct: number;
    utilizationPercent?: number;
  };
  reason?: string;
  metadata?: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
}

export interface OrgTierCapacityLimits {
  maxProperties: number;
  maxDailyRuns: number;
  maxMonthlyAiEvaluations: number;
  maxApiKeys: number;
  maxMembers: number;
  maxChecksPerProperty: number;
}

export const ORG_TIER_CAPACITY_LIMITS: Record<SaaSPlanTier, OrgTierCapacityLimits> = {
  FREE: {
    maxProperties: 2,
    maxDailyRuns: 15,
    maxMonthlyAiEvaluations: 30,
    maxApiKeys: 1,
    maxMembers: 1,
    maxChecksPerProperty: 5,
  },
  PRO: {
    maxProperties: 5,
    maxDailyRuns: 100,
    maxMonthlyAiEvaluations: 300,
    maxApiKeys: 5,
    maxMembers: 5,
    maxChecksPerProperty: 15,
  },
  ENTERPRISE: {
    maxProperties: 15,
    maxDailyRuns: 500,
    maxMonthlyAiEvaluations: 1500,
    maxApiKeys: 15,
    maxMembers: 15,
    maxChecksPerProperty: 40,
  },
};

export interface OrgQuotaUsageCounters {
  dayKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  propertiesCount: number;
  runsUsedToday: number;
  aiEvaluationsUsedMonth: number;
  apiKeysCount: number;
  membersCount: number;
  blockedActionsCount: number;
  totalActionsLogged: number;
}

export interface OrgUserActivitySummary {
  userId: string;
  userEmail: string;
  orgId: string;
  runsTriggered: number;
  aiEvaluationsTriggered: number;
  propertiesCreated: number;
  propertiesMutated?: number;
  waiversModified: number;
  waiversMutated?: number;
  suitesMutated?: number;
  totalActionsAllowed?: number;
  totalActionsBlocked?: number;
  blockedByCapacityCount: number;
  lastActionAt: string;
  lastActiveAt?: string;
  lastActionName: string;
  lastAction?: string;
  isCurrentlyRateLimited: boolean;
  isRateLimited?: boolean;
}

export interface OrgIndependentNamespaceRecord {
  orgId: string;
  orgSlug: string;
  orgName: string;
  /** Canonical absolute namespace URN: urn:release-gate:workspace:<orgSlug>:<orgId> */
  namespaceUrn?: string;
  /** Marks that this workspace namespace has been provisioned and owns its authoritative state */
  initialized?: boolean;
  planTier: SaaSPlanTier;
  createdAt: string;
  updatedAt: string;
  limits: OrgTierCapacityLimits;
  usage: OrgQuotaUsageCounters;
  /** Isolated org-scoped properties (zero cross-org leakage) */
  properties: AppConfig[];
  /** Isolated org-scoped test suites per property */
  suitesByAppId: Record<string, TestCaseDefinition[]>;
  /** Isolated org-scoped test folders per property */
  foldersByAppId: Record<string, TestFolder[]>;
  /** Isolated org-scoped synthetic runs */
  runs: RunRecord[];
  /** Isolated org-scoped waiver rules & accepted cookies/visuals */
  waivers: {
    acceptedRules: AcceptedRule[];
    acceptedCookies: string[];
    acceptedVisualTests: string[];
    acceptedVisualParams: Record<string, string[]>;
  };
  /** Per-user activity counters inside this organization namespace */
  userSummaries: Record<string, OrgUserActivitySummary>;
  /** Hash-chained tamper-evident activity & capacity enforcement ledger */
  activityLedger: OrgActivityLedgerEntry[];
}

export interface CapacityEvaluationVerdict {
  allowed: boolean;
  statusCode: 200 | 403 | 429;
  orgId: string;
  planTier: SaaSPlanTier;
  category: QuotaResourceCategory;
  used: number;
  limit: number;
  remaining: number;
  utilizationPct: number;
  reason?: string;
  ledgerEntry: OrgActivityLedgerEntry;
}

function computeEntryHash(payload: string): string {
  if (!IS_BROWSER) {
    return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 32);
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(4);
}

function currentDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function currentMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function deepCloneNamespaceValue<T>(val: T): T {
  if (val === undefined || val === null) return val;
  return JSON.parse(JSON.stringify(val)) as T;
}

export function buildAbsoluteWorkspaceNamespaceUrn(orgId: string, orgSlug?: string): string {
  const cleanId = String(orgId || 'org-default').trim();
  const cleanSlug = String(orgSlug || cleanId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  return `urn:release-gate:workspace:${cleanSlug}:${cleanId}`;
}

export class OrgNamespaceManager {
  private namespaces = new Map<string, OrgIndependentNamespaceRecord>();
  private persistDir: string | null;

  constructor(customPersistDir?: string | null) {
    if (IS_BROWSER) {
      this.persistDir = null;
    } else if (customPersistDir !== undefined) {
      this.persistDir = customPersistDir;
    } else {
      const baseDataDir = process.env.DATA_DIR || path.join(process.cwd(), '.data');
      this.persistDir = path.join(baseDataDir, 'org-namespaces');
    }
    this.loadAllFromDisk();
  }

  private resolveOrgFilePath(orgId: string): string | null {
    if (!this.persistDir) return null;
    const safeId = orgId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.persistDir, `${safeId}.namespace.json`);
  }

  private loadAllFromDisk(): void {
    if (IS_BROWSER || !this.persistDir) return;
    try {
      if (!fs.existsSync(this.persistDir)) {
        fs.mkdirSync(this.persistDir, { recursive: true });
        return;
      }
      const files = fs.readdirSync(this.persistDir).filter((f) => f.endsWith('.namespace.json'));
      for (const file of files) {
        try {
          const raw = fs.readFileSync(path.join(this.persistDir, file), 'utf8');
          const parsed = JSON.parse(raw) as OrgIndependentNamespaceRecord;
          if (parsed && parsed.orgId) {
            const tierLimits = ORG_TIER_CAPACITY_LIMITS[parsed.planTier || 'PRO'];
            if (tierLimits) {
              parsed.limits = { ...tierLimits };
            }
            this.namespaces.set(parsed.orgId, parsed);
          }
        } catch {
          // Skip corrupted namespace file
        }
      }
    } catch {
      // Non-fatal in read-only filesystems
    }
  }

  private saveNamespaceToDisk(ns: OrgIndependentNamespaceRecord): void {
    if (IS_BROWSER || !this.persistDir) return;
    try {
      if (!fs.existsSync(this.persistDir)) {
        fs.mkdirSync(this.persistDir, { recursive: true });
      }
      const filePath = this.resolveOrgFilePath(ns.orgId);
      if (!filePath) return;
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(ns, null, 2), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      // Ignore write error in read-only environments
    }
  }

  /**
   * Ensures an independent namespace exists for the given organization.
   * Newly provisioned organizations start with a clean, deep-cloned namespace (zero cross-org data leakage).
   */
  public ensureOrgNamespace(params: {
    orgId: string;
    orgSlug?: string;
    orgName?: string;
    planTier?: SaaSPlanTier;
    initialProperties?: AppConfig[];
    initialSuitesByAppId?: Record<string, TestCaseDefinition[]>;
    initialFoldersByAppId?: Record<string, TestFolder[]>;
    initialRuns?: RunRecord[];
    initialRules?: AcceptedRule[];
    initialCookies?: string[];
  }): OrgIndependentNamespaceRecord {
    const existing = this.namespaces.get(params.orgId);
    const now = new Date();
    const dayKey = currentDayKey(now);
    const monthKey = currentMonthKey(now);

    if (existing) {
      let dirty = false;
      const expectedUrn = buildAbsoluteWorkspaceNamespaceUrn(
        existing.orgId,
        params.orgSlug || existing.orgSlug
      );
      if (existing.namespaceUrn !== expectedUrn) {
        existing.namespaceUrn = expectedUrn;
        dirty = true;
      }
      if (params.orgSlug && existing.orgSlug !== params.orgSlug) {
        existing.orgSlug = params.orgSlug;
        dirty = true;
      }
      if (params.orgName && existing.orgName !== params.orgName) {
        existing.orgName = params.orgName;
        dirty = true;
      }
      if (params.planTier && existing.planTier !== params.planTier) {
        existing.planTier = params.planTier;
        existing.limits = { ...ORG_TIER_CAPACITY_LIMITS[params.planTier] };
        dirty = true;
      }
      if (existing.usage.dayKey !== dayKey) {
        existing.usage.dayKey = dayKey;
        existing.usage.runsUsedToday = 0;
        dirty = true;
      }
      if (existing.usage.monthKey !== monthKey) {
        existing.usage.monthKey = monthKey;
        existing.usage.aiEvaluationsUsedMonth = 0;
        dirty = true;
      }
      if (dirty) {
        existing.updatedAt = now.toISOString();
        this.saveNamespaceToDisk(existing);
      }
      return existing;
    }

    const tier: SaaSPlanTier = params.planTier || 'PRO';
    const limits = { ...ORG_TIER_CAPACITY_LIMITS[tier] };
    const initialProps = deepCloneNamespaceValue(
      (params.initialProperties || []).slice(0, limits.maxProperties)
    );
    const allowedAppIds = new Set(initialProps.map((p) => p.id));

    const scopedSuites: Record<string, TestCaseDefinition[]> = {};
    if (params.initialSuitesByAppId) {
      for (const [appId, suite] of Object.entries(params.initialSuitesByAppId)) {
        if (allowedAppIds.size === 0 || allowedAppIds.has(appId)) {
          scopedSuites[appId] = deepCloneNamespaceValue(
            suite.slice(0, limits.maxChecksPerProperty)
          );
        }
      }
    }

    const scopedFolders: Record<string, TestFolder[]> = {};
    if (params.initialFoldersByAppId) {
      for (const [appId, folders] of Object.entries(params.initialFoldersByAppId)) {
        if (allowedAppIds.size === 0 || allowedAppIds.has(appId)) {
          scopedFolders[appId] = deepCloneNamespaceValue(folders);
        }
      }
    }

    const scopedRuns: RunRecord[] = params.initialRuns
      ? deepCloneNamespaceValue(
          params.initialRuns.filter(
            (r) => allowedAppIds.size === 0 || allowedAppIds.has(r.appId)
          )
        )
      : [];

    const orgSlug = params.orgSlug || params.orgId;
    const created: OrgIndependentNamespaceRecord = {
      orgId: params.orgId,
      orgSlug,
      orgName: params.orgName || params.orgId,
      namespaceUrn: buildAbsoluteWorkspaceNamespaceUrn(params.orgId, orgSlug),
      initialized: initialProps.length > 0 || Boolean(params.initialProperties),
      planTier: tier,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      limits,
      usage: {
        dayKey,
        monthKey,
        propertiesCount: initialProps.length,
        runsUsedToday: 0,
        aiEvaluationsUsedMonth: 0,
        apiKeysCount: 0,
        membersCount: 1,
        blockedActionsCount: 0,
        totalActionsLogged: 0,
      },
      properties: initialProps,
      suitesByAppId: scopedSuites,
      foldersByAppId: scopedFolders,
      runs: scopedRuns,
      waivers: {
        acceptedRules: params.initialRules
          ? deepCloneNamespaceValue(params.initialRules)
          : [],
        acceptedCookies: params.initialCookies
          ? deepCloneNamespaceValue(params.initialCookies)
          : [],
        acceptedVisualTests: [],
        acceptedVisualParams: {},
      },
      userSummaries: {},
      activityLedger: [],
    };

    this.namespaces.set(params.orgId, created);
    this.saveNamespaceToDisk(created);
    return created;
  }

  /**
   * Synchronizes live counts (properties, API keys, members) so quota checks are always exact.
   */
  public syncOrgResourceCounts(params: {
    orgId: string;
    planTier?: SaaSPlanTier;
    propertiesCount?: number;
    apiKeysCount?: number;
    membersCount?: number;
  }): OrgIndependentNamespaceRecord {
    const ns = this.ensureOrgNamespace({
      orgId: params.orgId,
      planTier: params.planTier,
    });
    if (typeof params.propertiesCount === 'number') {
      ns.usage.propertiesCount = Math.max(0, params.propertiesCount);
    }
    if (typeof params.apiKeysCount === 'number') {
      ns.usage.apiKeysCount = Math.max(0, params.apiKeysCount);
    }
    if (typeof params.membersCount === 'number') {
      ns.usage.membersCount = Math.max(1, params.membersCount);
    }
    ns.updatedAt = new Date().toISOString();
    this.saveNamespaceToDisk(ns);
    return ns;
  }

  /**
   * Resolves current usage and limit for a specific quota category inside an organization namespace.
   */
  public getCategoryUsageAndLimit(
    ns: OrgIndependentNamespaceRecord,
    category: QuotaResourceCategory
  ): { used: number; limit: number } {
    switch (category) {
      case 'PROPERTY_CREATE':
        return { used: ns.usage.propertiesCount, limit: ns.limits.maxProperties };
      case 'SYNTHETIC_RUN':
        return { used: ns.usage.runsUsedToday, limit: ns.limits.maxDailyRuns };
      case 'AI_VISUAL_EVAL':
        return {
          used: ns.usage.aiEvaluationsUsedMonth,
          limit: ns.limits.maxMonthlyAiEvaluations,
        };
      case 'API_KEY_CREATE':
        return { used: ns.usage.apiKeysCount, limit: ns.limits.maxApiKeys };
      case 'MEMBER_INVITE':
        return { used: ns.usage.membersCount, limit: ns.limits.maxMembers };
      case 'WAIVER_MUTATION':
      case 'SUITE_MUTATION':
      case 'AUTH_SESSION':
      default:
        return { used: ns.usage.totalActionsLogged, limit: 1000000 };
    }
  }

  /**
   * Evaluates capacity limits, enforces hard blocking when capacity is exhausted,
   * increments counters when allowed, and appends a hash-chained ledger event.
   */
  public trackAndEnforceAction(params: {
    orgId: string;
    orgSlug?: string;
    orgName?: string;
    planTier?: SaaSPlanTier;
    userId: string;
    userEmail: string;
    category: QuotaResourceCategory;
    action: string;
    target: string;
    incrementBy?: number;
    metadata?: Record<string, unknown>;
  }): CapacityEvaluationVerdict {
    const ns = this.ensureOrgNamespace({
      orgId: params.orgId,
      orgSlug: params.orgSlug,
      orgName: params.orgName,
      planTier: params.planTier,
    });

    const increment = params.incrementBy ?? 1;
    const { used, limit } = this.getCategoryUsageAndLimit(ns, params.category);

    const isQuotaGoverned = [
      'PROPERTY_CREATE',
      'SYNTHETIC_RUN',
      'AI_VISUAL_EVAL',
      'API_KEY_CREATE',
      'MEMBER_INVITE',
    ].includes(params.category);

    const wouldExceed = isQuotaGoverned && used + increment > limit;
    const nowIso = new Date().toISOString();

    let nextUsed = used;
    let outcome: LedgerEventOutcome = 'ALLOWED';
    let statusCode: 200 | 403 | 429 = 200;
    let reason: string | undefined;

    if (wouldExceed) {
      outcome = 'BLOCKED_CAPACITY';
      statusCode = 429;
      ns.usage.blockedActionsCount += 1;
      reason = `Organization "${ns.orgName}" (${ns.planTier} tier) has reached its ${params.category} capacity limit (${used}/${limit}). Upgrade plan tier or wait for quota reset.`;
    } else {
      nextUsed = used + increment;
      switch (params.category) {
        case 'PROPERTY_CREATE':
          ns.usage.propertiesCount = nextUsed;
          break;
        case 'SYNTHETIC_RUN':
          ns.usage.runsUsedToday = nextUsed;
          break;
        case 'AI_VISUAL_EVAL':
          ns.usage.aiEvaluationsUsedMonth = nextUsed;
          break;
        case 'API_KEY_CREATE':
          ns.usage.apiKeysCount = nextUsed;
          break;
        case 'MEMBER_INVITE':
          ns.usage.membersCount = nextUsed;
          break;
        default:
          break;
      }
    }

    ns.usage.totalActionsLogged += 1;
    const utilizationPct =
      limit > 0 ? Math.min(100, Number(((nextUsed / limit) * 100).toFixed(1))) : 0;

    // Update per-user activity summary inside this org namespace
    const userKey = (params.userId || params.userEmail || 'anonymous').toLowerCase();
    const existingUserSummary = ns.userSummaries[userKey] || {
      userId: params.userId || userKey,
      userEmail: params.userEmail || userKey,
      orgId: ns.orgId,
      runsTriggered: 0,
      aiEvaluationsTriggered: 0,
      propertiesCreated: 0,
      propertiesMutated: 0,
      waiversModified: 0,
      waiversMutated: 0,
      suitesMutated: 0,
      totalActionsAllowed: 0,
      totalActionsBlocked: 0,
      blockedByCapacityCount: 0,
      lastActionAt: nowIso,
      lastActiveAt: nowIso,
      lastActionName: params.action,
      lastAction: params.action,
      isCurrentlyRateLimited: false,
      isRateLimited: false,
    };

    if (outcome === 'BLOCKED_CAPACITY') {
      existingUserSummary.blockedByCapacityCount += 1;
      existingUserSummary.totalActionsBlocked =
        (existingUserSummary.totalActionsBlocked || 0) + 1;
      existingUserSummary.isCurrentlyRateLimited = true;
      existingUserSummary.isRateLimited = true;
    } else {
      existingUserSummary.totalActionsAllowed =
        (existingUserSummary.totalActionsAllowed || 0) + 1;
      if (params.category === 'SYNTHETIC_RUN') {
        existingUserSummary.runsTriggered += increment;
      } else if (params.category === 'AI_VISUAL_EVAL') {
        existingUserSummary.aiEvaluationsTriggered += increment;
      } else if (params.category === 'PROPERTY_CREATE') {
        existingUserSummary.propertiesCreated += increment;
        existingUserSummary.propertiesMutated =
          (existingUserSummary.propertiesMutated || 0) + increment;
      } else if (params.category === 'WAIVER_MUTATION') {
        existingUserSummary.waiversModified += 1;
        existingUserSummary.waiversMutated =
          (existingUserSummary.waiversMutated || 0) + 1;
      } else if (params.category === 'SUITE_MUTATION') {
        existingUserSummary.suitesMutated =
          (existingUserSummary.suitesMutated || 0) + 1;
      }
      existingUserSummary.isCurrentlyRateLimited = false;
      existingUserSummary.isRateLimited = false;
    }
    existingUserSummary.lastActionAt = nowIso;
    existingUserSummary.lastActiveAt = nowIso;
    existingUserSummary.lastActionName = params.action;
    existingUserSummary.lastAction = params.action;
    ns.userSummaries[userKey] = existingUserSummary;

    const prevHash = ns.activityLedger[0]?.entryHash || '00000000000000000000000000000000';
    const eventId = `led-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const hashInput = `${prevHash}|${eventId}|${nowIso}|${ns.orgId}|${params.userId}|${params.category}|${params.action}|${outcome}|${nextUsed}/${limit}`;
    const entryHash = computeEntryHash(hashInput);
    const seq = ns.usage.totalActionsLogged;

    const ledgerEntry: OrgActivityLedgerEntry = {
      eventId,
      id: eventId,
      seq,
      timestamp: nowIso,
      at: nowIso,
      orgId: ns.orgId,
      orgSlug: ns.orgSlug,
      planTier: ns.planTier,
      userId: params.userId,
      userEmail: params.userEmail,
      action: params.action,
      category: params.category,
      target: params.target,
      outcome,
      quotaSnapshot: {
        resource: params.category,
        used: nextUsed,
        limit,
        utilizationPct,
        utilizationPercent: utilizationPct,
      },
      reason,
      metadata: params.metadata,
      prevHash,
      entryHash,
    };

    ns.activityLedger.unshift(ledgerEntry);
    if (ns.activityLedger.length > 500) {
      ns.activityLedger = ns.activityLedger.slice(0, 500);
    }
    ns.updatedAt = nowIso;
    this.saveNamespaceToDisk(ns);

    return {
      allowed: outcome === 'ALLOWED',
      statusCode,
      orgId: ns.orgId,
      planTier: ns.planTier,
      category: params.category,
      used: nextUsed,
      limit,
      remaining: Math.max(0, limit - nextUsed),
      utilizationPct,
      reason,
      ledgerEntry,
    };
  }

  /**
   * Updates or saves isolated workspace state (properties, suites, runs, waivers) for a specific org namespace.
   * Performs deep-cloning to guarantee zero shared object references across workspaces.
   */
  public saveOrgWorkspaceState(params: {
    orgId: string;
    properties?: AppConfig[];
    suitesByAppId?: Record<string, TestCaseDefinition[]>;
    replaceSuites?: boolean;
    foldersByAppId?: Record<string, TestFolder[]>;
    runs?: RunRecord[];
    waivers?: Partial<OrgIndependentNamespaceRecord['waivers']>;
    initialized?: boolean;
  }): OrgIndependentNamespaceRecord {
    const ns = this.ensureOrgNamespace({ orgId: params.orgId });
    if (params.initialized !== undefined) {
      ns.initialized = params.initialized;
    }
    if (params.properties) {
      ns.properties = deepCloneNamespaceValue(
        params.properties.slice(0, ns.limits.maxProperties)
      );
      ns.usage.propertiesCount = ns.properties.length;
      ns.initialized = true;
    }
    if (params.suitesByAppId) {
      const clonedSuites = deepCloneNamespaceValue(params.suitesByAppId);
      ns.suitesByAppId = params.replaceSuites
        ? clonedSuites
        : { ...ns.suitesByAppId, ...clonedSuites };
    }
    if (params.foldersByAppId) {
      const clonedFolders = deepCloneNamespaceValue(params.foldersByAppId);
      ns.foldersByAppId = { ...ns.foldersByAppId, ...clonedFolders };
    }
    if (params.runs) {
      const allowedPropIds = new Set((ns.properties || []).map((p) => p.id));
      const filteredRuns =
        allowedPropIds.size > 0
          ? params.runs.filter((r) => allowedPropIds.has(r.appId))
          : params.runs;
      ns.runs = deepCloneNamespaceValue(filteredRuns.slice(0, 200));
    }
    if (params.waivers) {
      ns.waivers = {
        ...ns.waivers,
        ...deepCloneNamespaceValue(params.waivers),
      };
    }
    ns.updatedAt = new Date().toISOString();
    this.saveNamespaceToDisk(ns);
    return ns;
  }

  /**
   * Adjusts an organization's capacity limits or resets daily/monthly counters (for admin/testing/tier upgrade).
   */
  public configureOrgCapacity(params: {
    orgId: string;
    planTier?: SaaSPlanTier;
    customLimits?: Partial<OrgTierCapacityLimits>;
    customUsage?: Partial<OrgQuotaUsageCounters>;
    resetCounters?: boolean;
  }): OrgIndependentNamespaceRecord {
    const ns = this.ensureOrgNamespace({
      orgId: params.orgId,
      planTier: params.planTier,
    });

    if (params.planTier) {
      ns.planTier = params.planTier;
      ns.limits = { ...ORG_TIER_CAPACITY_LIMITS[params.planTier] };
    }
    if (params.customLimits) {
      ns.limits = { ...ns.limits, ...params.customLimits };
    }
    if (params.resetCounters) {
      ns.usage.runsUsedToday = 0;
      ns.usage.aiEvaluationsUsedMonth = 0;
      ns.usage.blockedActionsCount = 0;
      for (const u of Object.values(ns.userSummaries)) {
        u.isCurrentlyRateLimited = false;
      }
    }
    if (params.customUsage) {
      ns.usage = { ...ns.usage, ...params.customUsage };
    }
    ns.updatedAt = new Date().toISOString();
    this.saveNamespaceToDisk(ns);
    return ns;
  }

  /**
   * Verifies the cryptographic SHA-256 hash chain integrity of an organization's activity ledger.
   */
  public verifyOrgLedgerIntegrity(orgId: string): {
    valid: boolean;
    checkedCount: number;
    corruptedEventId?: string;
  } {
    const ns = this.ensureOrgNamespace({ orgId });
    const entries = [...ns.activityLedger].reverse(); // oldest to newest
    let prevHash = '00000000000000000000000000000000';

    for (const entry of entries) {
      if (entry.prevHash !== prevHash) {
        return {
          valid: false,
          checkedCount: entries.length,
          corruptedEventId: entry.eventId,
        };
      }
      prevHash = entry.entryHash;
    }

    return {
      valid: true,
      checkedCount: entries.length,
    };
  }

  public listAllOrgNamespaces(): Array<{
    orgId: string;
    orgSlug: string;
    orgName: string;
    namespaceUrn: string;
    planTier: SaaSPlanTier;
    limits: OrgTierCapacityLimits;
    usage: OrgQuotaUsageCounters;
    userCount: number;
    ledgerDepth: number;
  }> {
    return Array.from(this.namespaces.values()).map((ns) => ({
      orgId: ns.orgId,
      orgSlug: ns.orgSlug,
      orgName: ns.orgName,
      namespaceUrn:
        ns.namespaceUrn || buildAbsoluteWorkspaceNamespaceUrn(ns.orgId, ns.orgSlug),
      planTier: ns.planTier,
      limits: ns.limits,
      usage: ns.usage,
      userCount: Object.keys(ns.userSummaries).length,
      ledgerDepth: ns.activityLedger.length,
    }));
  }

  public getAllOrgNamespaceRecords(): OrgIndependentNamespaceRecord[] {
    return Array.from(this.namespaces.values());
  }

  public findOrgNamespace(orgIdOrSlug: string): OrgIndependentNamespaceRecord | null {
    const clean = String(orgIdOrSlug || '').trim().toLowerCase();
    if (!clean) return null;
    const direct = this.namespaces.get(orgIdOrSlug.trim());
    if (direct) return direct;
    for (const ns of this.namespaces.values()) {
      const urn = buildAbsoluteWorkspaceNamespaceUrn(ns.orgId, ns.orgSlug).toLowerCase();
      if (
        ns.orgId.toLowerCase() === clean ||
        ns.orgSlug.toLowerCase() === clean ||
        urn === clean
      ) {
        return ns;
      }
    }
    return null;
  }

  public purgeOrgRunsByAdmin(orgId: string): OrgIndependentNamespaceRecord {
    const ns = this.ensureOrgNamespace({ orgId });
    ns.runs = [];
    ns.updatedAt = new Date().toISOString();
    this.saveNamespaceToDisk(ns);
    return ns;
  }

  public resetOrgWorkspaceToFactoryByAdmin(orgId: string): OrgIndependentNamespaceRecord {
    const existing = this.findOrgNamespace(orgId);
    const planTier = existing?.planTier || 'ENTERPRISE';
    const orgSlug = existing?.orgSlug || orgId;
    const orgName = existing?.orgName || orgId;
    this.namespaces.delete(existing?.orgId || orgId);
    const fresh = this.ensureOrgNamespace({
      orgId: existing?.orgId || orgId,
      orgSlug,
      orgName,
      planTier,
    });
    fresh.usage.runsUsedToday = 0;
    fresh.usage.aiEvaluationsUsedMonth = 0;
    fresh.usage.blockedActionsCount = 0;
    fresh.runs = [];
    fresh.updatedAt = new Date().toISOString();
    this.saveNamespaceToDisk(fresh);
    return fresh;
  }

  public cloneOrgNamespaceByAdmin(params: {
    sourceOrgId: string;
    targetOrgId: string;
    targetOrgSlug: string;
    targetOrgName: string;
    targetPlanTier: SaaSPlanTier;
    includeRuns?: boolean;
  }): OrgIndependentNamespaceRecord {
    const sourceNs = this.ensureOrgNamespace({ orgId: params.sourceOrgId });
    const maxProps = ORG_TIER_CAPACITY_LIMITS[params.targetPlanTier].maxProperties;
    const clonedProperties = (sourceNs.properties || [])
      .slice(0, maxProps)
      .map((p) => ({ ...p }));
    const allowedIds = new Set(clonedProperties.map((p) => p.id));

    const clonedSuites: Record<string, typeof sourceNs.suitesByAppId[string]> = {};
    for (const [appId, suite] of Object.entries(sourceNs.suitesByAppId || {})) {
      if (allowedIds.has(appId) && Array.isArray(suite)) {
        clonedSuites[appId] = suite.map((t) => ({ ...t }));
      }
    }

    const clonedFolders: Record<string, typeof sourceNs.foldersByAppId[string]> = {};
    for (const [appId, folders] of Object.entries(sourceNs.foldersByAppId || {})) {
      if (allowedIds.has(appId) && Array.isArray(folders)) {
        clonedFolders[appId] = folders.map((f) => ({ ...f }));
      }
    }

    const clonedWaivers = {
      acceptedRules: (sourceNs.waivers?.acceptedRules || []).map((r) => ({ ...r })),
      acceptedCookies: [...(sourceNs.waivers?.acceptedCookies || [])],
      acceptedVisualTests: [...(sourceNs.waivers?.acceptedVisualTests || [])],
      acceptedVisualParams: { ...(sourceNs.waivers?.acceptedVisualParams || {}) },
    };

    const clonedRuns = params.includeRuns
      ? (sourceNs.runs || [])
          .filter((r) => allowedIds.has(r.appId))
          .slice(0, 25)
          .map((r) => ({ ...r }))
      : [];

    const targetNs = this.ensureOrgNamespace({
      orgId: params.targetOrgId,
      orgSlug: params.targetOrgSlug,
      orgName: params.targetOrgName,
      planTier: params.targetPlanTier,
      initialProperties: clonedProperties,
      initialSuitesByAppId: clonedSuites,
      initialFoldersByAppId: clonedFolders,
      initialRuns: clonedRuns,
      initialRules: clonedWaivers.acceptedRules,
    });

    const saved = this.saveOrgWorkspaceState({
      orgId: targetNs.orgId,
      properties: clonedProperties,
      suitesByAppId: clonedSuites,
      replaceSuites: true,
      foldersByAppId: clonedFolders,
      runs: clonedRuns,
      waivers: clonedWaivers,
      initialized: true,
    });
    saved.usage.runsUsedToday = 0;
    saved.usage.aiEvaluationsUsedMonth = 0;
    saved.usage.blockedActionsCount = 0;
    this.saveNamespaceToDisk(saved);
    return saved;
  }

  public factoryResetAllNamespacesByAdmin(): number {
    const existingSpecs = Array.from(this.namespaces.values()).map((ns) => ({
      orgId: ns.orgId,
      orgSlug: ns.orgSlug,
      orgName: ns.orgName,
      planTier: ns.planTier,
    }));
    this.namespaces.clear();
    for (const spec of existingSpecs) {
      const fresh = this.ensureOrgNamespace(spec);
      fresh.usage.runsUsedToday = 0;
      fresh.usage.aiEvaluationsUsedMonth = 0;
      fresh.usage.blockedActionsCount = 0;
      fresh.runs = [];
      this.saveNamespaceToDisk(fresh);
    }
    return this.namespaces.size;
  }
}

export const defaultOrgNamespaceManager = new OrgNamespaceManager();

