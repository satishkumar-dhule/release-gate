import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_TEMPLATE_CONFIG } from '../config/template.config';
import { hashUserPassword, verifyUserPassword } from './userManager';

export type SaaSOrgRole = 'OWNER' | 'ADMIN' | 'RELEASE_ENGINEER' | 'VIEWER';
export type SaaSPlanTier = 'FREE' | 'PRO' | 'ENTERPRISE';

export interface SaaSUserRecord {
  userId: string;
  handle: string;
  email: string;
  displayName: string;
  jobTitle: string;
  avatarUrl?: string;
  authProvider: 'credentials' | 'google';
  status: 'ACTIVE' | 'SUSPENDED';
  defaultOrgId: string;
  createdAt: string;
  lastLoginAt: string | null;
  loginCount: number;
  passwordHash: string;
  passwordSalt: string;
}

export type PublicSaaSUser = Omit<SaaSUserRecord, 'passwordHash' | 'passwordSalt'>;

export interface SaaSOrgMember {
  userId: string;
  handle: string;
  email: string;
  displayName: string;
  role: SaaSOrgRole;
  joinedAt: string;
  invitedBy: string;
  status: 'ACTIVE' | 'INVITED';
}

export interface SaaSOrgApiKey {
  keyId: string;
  orgId: string;
  label: string;
  prefix: string;
  keyHash: string;
  scopes: Array<'runs:trigger' | 'verdicts:read' | 'policies:write' | 'mcp:execute'>;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  status: 'ACTIVE' | 'REVOKED';
}

export type PublicSaaSOrgApiKey = Omit<SaaSOrgApiKey, 'keyHash'>;

export interface SaaSOrganization {
  orgId: string;
  slug: string;
  name: string;
  planTier: SaaSPlanTier;
  ownerId: string;
  ssoDomain?: string;
  ssoEnforced: boolean;
  propertyIds: string[];
  quotas: {
    maxProperties: number;
    maxDailyRuns: number;
    maxMonthlyAiEvaluations: number;
    runsUsedToday: number;
    aiEvaluationsUsedMonth: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SaaSAuditEvent {
  id: string;
  orgId: string;
  actorUserId: string;
  actorEmail: string;
  action:
    | 'USER_LOGIN'
    | 'USER_REGISTERED'
    | 'ORG_CREATED'
    | 'ORG_SWITCHED'
    | 'MEMBER_INVITED'
    | 'MEMBER_ROLE_UPDATED'
    | 'MEMBER_REMOVED'
    | 'API_KEY_CREATED'
    | 'API_KEY_REVOKED'
    | 'ORG_PROPERTIES_UPDATED';
  summary: string;
  at: string;
}

export interface SaaSSessionContext {
  user: PublicSaaSUser;
  activeOrg: SaaSOrganization;
  activeRole: SaaSOrgRole;
  organizations: Array<SaaSOrganization & { memberRole: SaaSOrgRole; memberCount: number }>;
  activeOrgMembers: SaaSOrgMember[];
  activeOrgApiKeys: PublicSaaSOrgApiKey[];
  recentAuditLogs: SaaSAuditEvent[];
  permissions: Array<
    | 'org:manage_billing'
    | 'org:manage_members'
    | 'org:manage_api_keys'
    | 'properties:write'
    | 'runs:trigger'
    | 'waivers:accept'
    | 'verdicts:read'
  >;
}

interface PersistedSaaSTenantState {
  users: Record<string, SaaSUserRecord>;
  organizations: Record<string, SaaSOrganization>;
  memberships: Record<string, Record<string, SaaSOrgMember>>;
  apiKeys: Record<string, SaaSOrgApiKey[]>;
  auditLogs: SaaSAuditEvent[];
}

interface ActiveSessionTokenRecord {
  token: string;
  userId: string;
  activeOrgId: string;
  issuedAt: number;
  expiresAt: number;
}

const PLAN_QUOTAS: Record<
  SaaSPlanTier,
  { maxProperties: number; maxDailyRuns: number; maxMonthlyAiEvaluations: number }
> = {
  FREE: {
    maxProperties: 3,
    maxDailyRuns: 50,
    maxMonthlyAiEvaluations: 100,
  },
  PRO: {
    maxProperties: 15,
    maxDailyRuns: 1000,
    maxMonthlyAiEvaluations: 5000,
  },
  ENTERPRISE: {
    maxProperties: 100,
    maxDailyRuns: 25000,
    maxMonthlyAiEvaluations: 100000,
  },
};

export function getRolePermissions(
  role: SaaSOrgRole
): SaaSSessionContext['permissions'] {
  switch (role) {
    case 'OWNER':
      return [
        'org:manage_billing',
        'org:manage_members',
        'org:manage_api_keys',
        'properties:write',
        'runs:trigger',
        'waivers:accept',
        'verdicts:read',
      ];
    case 'ADMIN':
      return [
        'org:manage_members',
        'org:manage_api_keys',
        'properties:write',
        'runs:trigger',
        'waivers:accept',
        'verdicts:read',
      ];
    case 'RELEASE_ENGINEER':
      return ['runs:trigger', 'waivers:accept', 'verdicts:read'];
    case 'VIEWER':
    default:
      return ['verdicts:read'];
  }
}

function toPublicUser(u: SaaSUserRecord): PublicSaaSUser {
  const { passwordHash: _h, passwordSalt: _s, ...pub } = u;
  return pub;
}

function toPublicApiKey(k: SaaSOrgApiKey): PublicSaaSOrgApiKey {
  const { keyHash: _h, ...pub } = k;
  return pub;
}

function slugifyOrgName(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'workspace-org'
  );
}

export class SaaSTenantManager {
  private state: PersistedSaaSTenantState;
  private sessions = new Map<string, ActiveSessionTokenRecord>();
  private persistFilePath: string | null;

  constructor(persistFilePath?: string | null) {
    this.persistFilePath =
      persistFilePath === undefined
        ? path.join(process.cwd(), '.data', 'saas-tenants.json')
        : persistFilePath;
    this.state = this.loadOrSeedState();
  }

  private loadOrSeedState(): PersistedSaaSTenantState {
    if (this.persistFilePath && fs.existsSync(this.persistFilePath)) {
      try {
        const raw = fs.readFileSync(this.persistFilePath, 'utf8');
        const parsed = JSON.parse(raw) as PersistedSaaSTenantState;
        if (parsed && parsed.users && parsed.organizations && parsed.memberships) {
          return parsed;
        }
      } catch {
        // Fall through to seed default state
      }
    }
    const seeded = this.buildSeedState();
    this.saveState(seeded);
    return seeded;
  }

  private saveState(stateToSave: PersistedSaaSTenantState = this.state): void {
    if (!this.persistFilePath) return;
    try {
      const dir = path.dirname(this.persistFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.persistFilePath, JSON.stringify(stateToSave, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only environments
    }
  }

  private buildSeedState(): PersistedSaaSTenantState {
    const now = '2026-11-28T09:00:00.000Z';
    const allPropIds = DEFAULT_TEMPLATE_CONFIG.properties.map((p) => p.id);
    const regionalPropIds = allPropIds.filter((id) =>
      ['americas', 'emea', 'apac', 'uk', 'germany', 'japan', 'india', 'anz'].includes(id)
    );
    const sandboxPropIds = allPropIds.slice(0, 3);

    const adminPass = hashUserPassword(
      process.env.SAAS_ADMIN_PASSCODE || 'AkamaiGate#2026'
    );
    const srePass = hashUserPassword('SreRelease#2026');
    const qaPass = hashUserPassword('QaAuditor#2026');

    const users: Record<string, SaaSUserRecord> = {
      'usr-01-principal': {
        userId: 'usr-01-principal',
        handle: 'satish-admin',
        email: 'satishkumardhule@gmail.com',
        displayName: 'Satish Kumar Dhule',
        jobTitle: 'Principal Edge & Release Architect',
        authProvider: 'credentials',
        status: 'ACTIVE',
        defaultOrgId: 'org-global-edge',
        createdAt: now,
        lastLoginAt: now,
        loginCount: 24,
        passwordHash: adminPass.hash,
        passwordSalt: adminPass.salt,
      },
      'usr-02-sre-oncall': {
        userId: 'usr-02-sre-oncall',
        handle: 'sre-oncall',
        email: 'sre-oncall@salesforce.com',
        displayName: 'Elena Rostova (Staff SRE)',
        jobTitle: 'Staff Site Reliability Engineer',
        authProvider: 'credentials',
        status: 'ACTIVE',
        defaultOrgId: 'org-global-edge',
        createdAt: now,
        lastLoginAt: now,
        loginCount: 14,
        passwordHash: srePass.hash,
        passwordSalt: srePass.salt,
      },
      'usr-03-qa-auditor': {
        userId: 'usr-03-qa-auditor',
        handle: 'qa-auditor',
        email: 'qa-auditor@enterprise.io',
        displayName: 'Marcus Vance (QA Release Auditor)',
        jobTitle: 'Compliance & Visual QA Lead',
        authProvider: 'credentials',
        status: 'ACTIVE',
        defaultOrgId: 'org-regional-cloud',
        createdAt: now,
        lastLoginAt: now,
        loginCount: 7,
        passwordHash: qaPass.hash,
        passwordSalt: qaPass.salt,
      },
    };

    const organizations: Record<string, SaaSOrganization> = {
      'org-global-edge': {
        orgId: 'org-global-edge',
        slug: 'global-edge-prod',
        name: 'Global Edge Production Org',
        planTier: 'ENTERPRISE',
        ownerId: 'usr-01-principal',
        ssoDomain: 'salesforce.com',
        ssoEnforced: true,
        propertyIds: allPropIds,
        quotas: {
          ...PLAN_QUOTAS.ENTERPRISE,
          runsUsedToday: 142,
          aiEvaluationsUsedMonth: 618,
        },
        createdAt: now,
        updatedAt: now,
      },
      'org-regional-cloud': {
        orgId: 'org-regional-cloud',
        slug: 'regional-emea-apac',
        name: 'Regional EMEA & APAC Cloud',
        planTier: 'PRO',
        ownerId: 'usr-01-principal',
        ssoDomain: 'enterprise.io',
        ssoEnforced: false,
        propertyIds: regionalPropIds.length > 0 ? regionalPropIds : allPropIds.slice(0, 6),
        quotas: {
          ...PLAN_QUOTAS.PRO,
          runsUsedToday: 38,
          aiEvaluationsUsedMonth: 215,
        },
        createdAt: now,
        updatedAt: now,
      },
      'org-core-portals': {
        orgId: 'org-core-portals',
        slug: 'core-digital-sandbox',
        name: 'Core Digital Portals Sandbox',
        planTier: 'FREE',
        ownerId: 'usr-01-principal',
        ssoEnforced: false,
        propertyIds: sandboxPropIds,
        quotas: {
          ...PLAN_QUOTAS.FREE,
          runsUsedToday: 9,
          aiEvaluationsUsedMonth: 19,
        },
        createdAt: now,
        updatedAt: now,
      },
    };

    const memberships: Record<string, Record<string, SaaSOrgMember>> = {
      'org-global-edge': {
        'usr-01-principal': {
          userId: 'usr-01-principal',
          handle: 'satish-admin',
          email: 'satishkumardhule@gmail.com',
          displayName: 'Satish Kumar Dhule',
          role: 'OWNER',
          joinedAt: now,
          invitedBy: 'system-bootstrap',
          status: 'ACTIVE',
        },
        'usr-02-sre-oncall': {
          userId: 'usr-02-sre-oncall',
          handle: 'sre-oncall',
          email: 'sre-oncall@salesforce.com',
          displayName: 'Elena Rostova (Staff SRE)',
          role: 'RELEASE_ENGINEER',
          joinedAt: now,
          invitedBy: 'usr-01-principal',
          status: 'ACTIVE',
        },
        'usr-03-qa-auditor': {
          userId: 'usr-03-qa-auditor',
          handle: 'qa-auditor',
          email: 'qa-auditor@enterprise.io',
          displayName: 'Marcus Vance (QA Release Auditor)',
          role: 'VIEWER',
          joinedAt: now,
          invitedBy: 'usr-01-principal',
          status: 'ACTIVE',
        },
      },
      'org-regional-cloud': {
        'usr-01-principal': {
          userId: 'usr-01-principal',
          handle: 'satish-admin',
          email: 'satishkumardhule@gmail.com',
          displayName: 'Satish Kumar Dhule',
          role: 'OWNER',
          joinedAt: now,
          invitedBy: 'system-bootstrap',
          status: 'ACTIVE',
        },
        'usr-03-qa-auditor': {
          userId: 'usr-03-qa-auditor',
          handle: 'qa-auditor',
          email: 'qa-auditor@enterprise.io',
          displayName: 'Marcus Vance (QA Release Auditor)',
          role: 'ADMIN',
          joinedAt: now,
          invitedBy: 'usr-01-principal',
          status: 'ACTIVE',
        },
      },
      'org-core-portals': {
        'usr-01-principal': {
          userId: 'usr-01-principal',
          handle: 'satish-admin',
          email: 'satishkumardhule@gmail.com',
          displayName: 'Satish Kumar Dhule',
          role: 'OWNER',
          joinedAt: now,
          invitedBy: 'system-bootstrap',
          status: 'ACTIVE',
        },
      },
    };

    const apiKeys: Record<string, SaaSOrgApiKey[]> = {
      'org-global-edge': [
        {
          keyId: 'key-prod-cicd-01',
          orgId: 'org-global-edge',
          label: 'GitHub Actions Pre-Cutover Release Gate',
          prefix: 'akg_live_9f4b2c',
          keyHash: crypto.createHash('sha256').update('akg_live_9f4b2c_seed').digest('hex'),
          scopes: ['runs:trigger', 'verdicts:read', 'mcp:execute'],
          createdBy: 'satishkumardhule@gmail.com',
          createdAt: now,
          lastUsedAt: now,
          status: 'ACTIVE',
        },
        {
          keyId: 'key-terraform-mcp-02',
          orgId: 'org-global-edge',
          label: 'AWS CloudWatch Synthetics & MCP Bridge',
          prefix: 'akg_live_3d81a0',
          keyHash: crypto.createHash('sha256').update('akg_live_3d81a0_seed').digest('hex'),
          scopes: ['runs:trigger', 'verdicts:read', 'policies:write', 'mcp:execute'],
          createdBy: 'satishkumardhule@gmail.com',
          createdAt: now,
          lastUsedAt: now,
          status: 'ACTIVE',
        },
      ],
      'org-regional-cloud': [
        {
          keyId: 'key-emea-canary-01',
          orgId: 'org-regional-cloud',
          label: 'EMEA Frankfurt PoP Canary Runner',
          prefix: 'akg_live_7c19e4',
          keyHash: crypto.createHash('sha256').update('akg_live_7c19e4_seed').digest('hex'),
          scopes: ['runs:trigger', 'verdicts:read'],
          createdBy: 'satishkumardhule@gmail.com',
          createdAt: now,
          lastUsedAt: now,
          status: 'ACTIVE',
        },
      ],
      'org-core-portals': [],
    };

    const auditLogs: SaaSAuditEvent[] = [
      {
        id: 'aud-1001',
        orgId: 'org-global-edge',
        actorUserId: 'usr-01-principal',
        actorEmail: 'satishkumardhule@gmail.com',
        action: 'ORG_CREATED',
        summary: 'Provisioned Global Edge Production Org (ENTERPRISE tier · 14 properties)',
        at: now,
      },
      {
        id: 'aud-1002',
        orgId: 'org-global-edge',
        actorUserId: 'usr-01-principal',
        actorEmail: 'satishkumardhule@gmail.com',
        action: 'MEMBER_INVITED',
        summary: 'Added Elena Rostova (sre-oncall) as RELEASE_ENGINEER',
        at: now,
      },
    ];

    return {
      users,
      organizations,
      memberships,
      apiKeys,
      auditLogs,
    };
  }

  /**
   * Resolves a user account by User ID (`usr-01-principal`), Handle (`satish-admin`), or Email (`satishkumardhule@gmail.com`).
   */
  public findUserByIdentifier(identifier: string): SaaSUserRecord | null {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return null;
    for (const user of Object.values(this.state.users)) {
      if (
        user.userId.toLowerCase() === clean ||
        user.handle.toLowerCase() === clean ||
        user.email.toLowerCase() === clean
      ) {
        return user;
      }
    }
    return null;
  }

  /**
   * Builds the full multi-tenant SaaS session context for a user and active organization.
   */
  public buildSessionContext(userId: string, preferredOrgId?: string): SaaSSessionContext {
    const user =
      this.state.users[userId] ||
      this.findUserByIdentifier(userId) ||
      this.state.users['usr-01-principal'];

    const userOrgs: Array<SaaSOrganization & { memberRole: SaaSOrgRole; memberCount: number }> = [];
    for (const org of Object.values(this.state.organizations)) {
      const orgMembersMap = this.state.memberships[org.orgId] || {};
      const membership = orgMembersMap[user.userId];
      if (membership) {
        userOrgs.push({
          ...org,
          memberRole: membership.role,
          memberCount: Object.keys(orgMembersMap).length,
        });
      }
    }

    if (userOrgs.length === 0) {
      const fallbackOrg = this.state.organizations['org-global-edge'];
      userOrgs.push({
        ...fallbackOrg,
        memberRole: 'VIEWER',
        memberCount: Object.keys(this.state.memberships[fallbackOrg.orgId] || {}).length,
      });
    }

    const activeOrgEntry =
      userOrgs.find((o) => o.orgId === preferredOrgId) ||
      userOrgs.find((o) => o.orgId === user.defaultOrgId) ||
      userOrgs[0];

    const activeOrg = this.state.organizations[activeOrgEntry.orgId] || activeOrgEntry;
    const activeRole = activeOrgEntry.memberRole;
    const activeOrgMembers = Object.values(
      this.state.memberships[activeOrg.orgId] || {}
    );
    const activeOrgApiKeys = (this.state.apiKeys[activeOrg.orgId] || []).map(
      toPublicApiKey
    );
    const recentAuditLogs = this.state.auditLogs
      .filter((a) => a.orgId === activeOrg.orgId)
      .slice(0, 25);

    return {
      user: toPublicUser(user),
      activeOrg,
      activeRole,
      organizations: userOrgs,
      activeOrgMembers,
      activeOrgApiKeys,
      recentAuditLogs,
      permissions: getRolePermissions(activeRole),
    };
  }

  /**
   * Authenticates a user by User ID (`usr-01-principal`), Handle (`satish-admin`), or Email (`satishkumardhule@gmail.com`) + Password.
   */
  public loginWithIdentifier(input: {
    identifier: string;
    password: string;
    preferredOrgId?: string;
  }): {
    authenticated: boolean;
    sessionToken?: string;
    context?: SaaSSessionContext;
    error?: string;
  } {
    const user = this.findUserByIdentifier(input.identifier);
    if (!user) {
      return {
        authenticated: false,
        error: `No account found matching User ID or Email "${input.identifier}".`,
      };
    }
    if (user.status !== 'ACTIVE') {
      return {
        authenticated: false,
        error: `Account "${user.userId}" is suspended. Contact your organization owner.`,
      };
    }

    const valid = verifyUserPassword(
      input.password,
      user.passwordSalt,
      user.passwordHash
    );
    if (!valid) {
      return {
        authenticated: false,
        error: 'Invalid credentials for the specified User ID / Email.',
      };
    }

    const now = new Date().toISOString();
    user.lastLoginAt = now;
    user.loginCount += 1;

    const context = this.buildSessionContext(user.userId, input.preferredOrgId);
    const token = `akg_saas_${crypto.randomBytes(24).toString('hex')}`;
    this.sessions.set(token, {
      token,
      userId: user.userId,
      activeOrgId: context.activeOrg.orgId,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
    });

    this.recordAudit({
      orgId: context.activeOrg.orgId,
      actorUserId: user.userId,
      actorEmail: user.email,
      action: 'USER_LOGIN',
      summary: `Authenticated via User ID/Email (${input.identifier}) into ${context.activeOrg.name}`,
    });
    this.saveState();

    return {
      authenticated: true,
      sessionToken: token,
      context,
    };
  }

  /**
   * Self-service SaaS Sign-Up: creates a new user account (with custom User ID/Handle + Email + Password)
   * and provisions a dedicated Organization workspace.
   */
  public registerAccountAndOrg(input: {
    userId: string;
    email: string;
    displayName: string;
    password: string;
    orgName?: string;
    planTier?: SaaSPlanTier;
    jobTitle?: string;
  }): {
    authenticated: boolean;
    sessionToken?: string;
    context?: SaaSSessionContext;
    error?: string;
  } {
    const cleanHandle = String(input.userId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-');
    const cleanEmail = String(input.email || '').trim().toLowerCase();

    if (!cleanHandle || cleanHandle.length < 2) {
      return {
        authenticated: false,
        error: 'User ID / Handle must be at least 2 characters (e.g., "edge-sre-01").',
      };
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return {
        authenticated: false,
        error: 'A valid work email address is required.',
      };
    }
    if (!input.password || input.password.length < 8) {
      return {
        authenticated: false,
        error: 'Password must be at least 8 characters.',
      };
    }

    if (this.findUserByIdentifier(cleanHandle) || this.findUserByIdentifier(cleanEmail)) {
      return {
        authenticated: false,
        error: 'An account with that User ID or Email already exists.',
      };
    }

    const now = new Date().toISOString();
    const userId = cleanHandle.startsWith('usr-') ? cleanHandle : `usr-${cleanHandle}`;
    const orgName =
      (input.orgName || '').trim() ||
      `${input.displayName || cleanHandle} Edge Workspace`;
    const orgSlug = slugifyOrgName(orgName);
    const orgId = `org-${orgSlug}-${crypto.randomBytes(2).toString('hex')}`;
    const planTier: SaaSPlanTier = input.planTier || 'PRO';
    const hashed = hashUserPassword(input.password);

    const newUser: SaaSUserRecord = {
      userId,
      handle: cleanHandle,
      email: cleanEmail,
      displayName: (input.displayName || '').trim() || cleanHandle,
      jobTitle: (input.jobTitle || '').trim() || 'Edge Release Architect',
      authProvider: 'credentials',
      status: 'ACTIVE',
      defaultOrgId: orgId,
      createdAt: now,
      lastLoginAt: now,
      loginCount: 1,
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
    };

    const defaultProps = DEFAULT_TEMPLATE_CONFIG.properties
      .slice(0, PLAN_QUOTAS[planTier].maxProperties)
      .map((p) => p.id);

    const newOrg: SaaSOrganization = {
      orgId,
      slug: orgSlug,
      name: orgName,
      planTier,
      ownerId: userId,
      ssoDomain: cleanEmail.split('@')[1],
      ssoEnforced: false,
      propertyIds: defaultProps,
      quotas: {
        ...PLAN_QUOTAS[planTier],
        runsUsedToday: 1,
        aiEvaluationsUsedMonth: 1,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.state.users[userId] = newUser;
    this.state.organizations[orgId] = newOrg;
    this.state.memberships[orgId] = {
      [userId]: {
        userId,
        handle: cleanHandle,
        email: cleanEmail,
        displayName: newUser.displayName,
        role: 'OWNER',
        joinedAt: now,
        invitedBy: userId,
        status: 'ACTIVE',
      },
    };
    this.state.apiKeys[orgId] = [];

    this.recordAudit({
      orgId,
      actorUserId: userId,
      actorEmail: cleanEmail,
      action: 'USER_REGISTERED',
      summary: `Registered User ID ${userId} (${cleanEmail}) and provisioned ${orgName} (${planTier})`,
    });
    this.saveState();

    const context = this.buildSessionContext(userId, orgId);
    const token = `akg_saas_${crypto.randomBytes(24).toString('hex')}`;
    this.sessions.set(token, {
      token,
      userId,
      activeOrgId: orgId,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
    });

    return {
      authenticated: true,
      sessionToken: token,
      context,
    };
  }

  /**
   * Synchronizes a Firebase Google Sign-In identity with the multi-tenant SaaS engine.
   */
  public loginOrSyncGoogleUser(input: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  }): {
    authenticated: boolean;
    sessionToken: string;
    context: SaaSSessionContext;
  } {
    const cleanEmail = input.email.trim().toLowerCase();
    let user = this.findUserByIdentifier(cleanEmail) || this.findUserByIdentifier(input.uid);
    const now = new Date().toISOString();

    if (!user) {
      const handleBase = cleanEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '-');
      const userId = `usr-${handleBase}`;
      const orgId = `org-${handleBase}-workspace`;
      const randomPass = hashUserPassword(crypto.randomBytes(16).toString('hex'));

      user = {
        userId,
        handle: handleBase,
        email: cleanEmail,
        displayName: input.displayName || handleBase,
        jobTitle: 'Cloud Release Engineer',
        avatarUrl: input.photoURL,
        authProvider: 'google',
        status: 'ACTIVE',
        defaultOrgId: this.state.organizations['org-global-edge']
          ? 'org-global-edge'
          : orgId,
        createdAt: now,
        lastLoginAt: now,
        loginCount: 1,
        passwordHash: randomPass.hash,
        passwordSalt: randomPass.salt,
      };
      this.state.users[userId] = user;

      if (this.state.memberships['org-global-edge']) {
        this.state.memberships['org-global-edge'][userId] = {
          userId,
          handle: user.handle,
          email: user.email,
          displayName: user.displayName,
          role: 'ADMIN',
          joinedAt: now,
          invitedBy: 'google-sso',
          status: 'ACTIVE',
        };
      }
    } else {
      user.lastLoginAt = now;
      user.loginCount += 1;
      if (input.photoURL) user.avatarUrl = input.photoURL;
    }

    const context = this.buildSessionContext(user.userId);
    const token = `akg_saas_${crypto.randomBytes(24).toString('hex')}`;
    this.sessions.set(token, {
      token,
      userId: user.userId,
      activeOrgId: context.activeOrg.orgId,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
    });

    this.recordAudit({
      orgId: context.activeOrg.orgId,
      actorUserId: user.userId,
      actorEmail: user.email,
      action: 'USER_LOGIN',
      summary: `Authenticated via Google Cloud OAuth (${user.email})`,
    });
    this.saveState();

    return {
      authenticated: true,
      sessionToken: token,
      context,
    };
  }

  public resolveSessionContext(token?: string | null): SaaSSessionContext | null {
    if (!token) return null;
    const rec = this.sessions.get(token);
    if (!rec) return null;
    if (Date.now() > rec.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    return this.buildSessionContext(rec.userId, rec.activeOrgId);
  }

  public switchOrganization(
    tokenOrUserId: string,
    targetOrgId: string
  ): SaaSSessionContext | null {
    const session = this.sessions.get(tokenOrUserId);
    const userId = session ? session.userId : tokenOrUserId;
    const user = this.findUserByIdentifier(userId);
    const org = this.state.organizations[targetOrgId];
    if (!user || !org) return null;

    const member = this.state.memberships[targetOrgId]?.[user.userId];
    if (!member) {
      throw new Error(`User ${user.userId} is not a member of organization ${org.name}`);
    }

    user.defaultOrgId = targetOrgId;
    if (session) {
      session.activeOrgId = targetOrgId;
    }

    this.recordAudit({
      orgId: targetOrgId,
      actorUserId: user.userId,
      actorEmail: user.email,
      action: 'ORG_SWITCHED',
      summary: `Switched active workspace to ${org.name} (${org.planTier})`,
    });
    this.saveState();
    return this.buildSessionContext(user.userId, targetOrgId);
  }

  public createOrganization(input: {
    actorUserId: string;
    name: string;
    slug?: string;
    planTier: SaaSPlanTier;
    propertyIds?: string[];
    ssoDomain?: string;
  }): SaaSOrganization {
    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Organization name is required.');
    }
    const slug = slugifyOrgName(input.slug || cleanName);
    const orgId = `org-${slug}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    const tier: SaaSPlanTier = input.planTier || 'PRO';
    const maxProps = PLAN_QUOTAS[tier].maxProperties;
    const assignedProps = (
      input.propertyIds && input.propertyIds.length > 0
        ? input.propertyIds
        : DEFAULT_TEMPLATE_CONFIG.properties.map((p) => p.id)
    ).slice(0, maxProps);

    const newOrg: SaaSOrganization = {
      orgId,
      slug,
      name: cleanName,
      planTier: tier,
      ownerId: actor.userId,
      ssoDomain: input.ssoDomain?.trim() || undefined,
      ssoEnforced: Boolean(input.ssoDomain?.trim()),
      propertyIds: assignedProps,
      quotas: {
        ...PLAN_QUOTAS[tier],
        runsUsedToday: 0,
        aiEvaluationsUsedMonth: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.state.organizations[orgId] = newOrg;
    this.state.memberships[orgId] = {
      [actor.userId]: {
        userId: actor.userId,
        handle: actor.handle,
        email: actor.email,
        displayName: actor.displayName,
        role: 'OWNER',
        joinedAt: now,
        invitedBy: actor.userId,
        status: 'ACTIVE',
      },
    };
    this.state.apiKeys[orgId] = [];
    actor.defaultOrgId = orgId;

    this.recordAudit({
      orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'ORG_CREATED',
      summary: `Created organization ${cleanName} (${tier} · ${assignedProps.length} properties)`,
    });
    this.saveState();
    return newOrg;
  }

  public inviteOrAddMember(input: {
    actorUserId: string;
    orgId: string;
    identifierOrEmail: string;
    displayName?: string;
    role: SaaSOrgRole;
  }): SaaSOrgMember {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error(`Organization ${input.orgId} not found`);

    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    const actorMembership = this.state.memberships[input.orgId]?.[actor.userId];
    if (!actorMembership || !['OWNER', 'ADMIN'].includes(actorMembership.role)) {
      throw new Error('Only OWNER or ADMIN roles can invite organization members.');
    }

    let targetUser = this.findUserByIdentifier(input.identifierOrEmail);
    const now = new Date().toISOString();

    if (!targetUser) {
      const raw = input.identifierOrEmail.trim().toLowerCase();
      const isEmail = raw.includes('@');
      const handle = isEmail
        ? raw.split('@')[0].replace(/[^a-z0-9._-]/g, '-')
        : raw.replace(/[^a-z0-9._-]/g, '-');
      const email = isEmail ? raw : `${handle}@${org.ssoDomain || 'enterprise.io'}`;
      const userId = handle.startsWith('usr-') ? handle : `usr-${handle}`;
      const defaultPass = hashUserPassword('AkamaiGate#2026');

      targetUser = {
        userId,
        handle,
        email,
        displayName: input.displayName?.trim() || handle,
        jobTitle: 'Release Engineer',
        authProvider: 'credentials',
        status: 'ACTIVE',
        defaultOrgId: org.orgId,
        createdAt: now,
        lastLoginAt: null,
        loginCount: 0,
        passwordHash: defaultPass.hash,
        passwordSalt: defaultPass.salt,
      };
      this.state.users[userId] = targetUser;
    }

    if (!this.state.memberships[org.orgId]) {
      this.state.memberships[org.orgId] = {};
    }

    const member: SaaSOrgMember = {
      userId: targetUser.userId,
      handle: targetUser.handle,
      email: targetUser.email,
      displayName: input.displayName?.trim() || targetUser.displayName,
      role: input.role,
      joinedAt: now,
      invitedBy: actor.userId,
      status: 'ACTIVE',
    };

    this.state.memberships[org.orgId][targetUser.userId] = member;
    this.recordAudit({
      orgId: org.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_INVITED',
      summary: `Added ${member.displayName} (${member.userId} / ${member.email}) as ${member.role}`,
    });
    this.saveState();
    return member;
  }

  public updateMemberRole(input: {
    actorUserId: string;
    orgId: string;
    targetUserId: string;
    nextRole: SaaSOrgRole;
  }): SaaSOrgMember {
    const orgMembers = this.state.memberships[input.orgId];
    if (!orgMembers) throw new Error('Organization not found');
    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    const actorRole = orgMembers[actor.userId]?.role;
    if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
      throw new Error('Insufficient permissions to update member roles.');
    }

    const target = orgMembers[input.targetUserId];
    if (!target) throw new Error('Target member not found in organization.');

    target.role = input.nextRole;
    this.recordAudit({
      orgId: input.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_ROLE_UPDATED',
      summary: `Updated ${target.handle} (${target.email}) role to ${input.nextRole}`,
    });
    this.saveState();
    return target;
  }

  public removeMember(input: {
    actorUserId: string;
    orgId: string;
    targetUserId: string;
  }): boolean {
    const org = this.state.organizations[input.orgId];
    const orgMembers = this.state.memberships[input.orgId];
    if (!org || !orgMembers) return false;
    if (org.ownerId === input.targetUserId) {
      throw new Error('Cannot remove the primary Organization Owner.');
    }

    const target = orgMembers[input.targetUserId];
    if (!target) return false;
    delete orgMembers[input.targetUserId];

    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    this.recordAudit({
      orgId: input.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'MEMBER_REMOVED',
      summary: `Removed ${target.handle} (${target.email}) from ${org.name}`,
    });
    this.saveState();
    return true;
  }

  public updateOrgProperties(input: {
    actorUserId: string;
    orgId: string;
    propertyIds: string[];
  }): SaaSOrganization {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error('Organization not found');
    const maxProps = org.quotas.maxProperties;
    org.propertyIds = Array.from(new Set(input.propertyIds)).slice(0, maxProps);
    org.updatedAt = new Date().toISOString();

    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    this.recordAudit({
      orgId: org.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'ORG_PROPERTIES_UPDATED',
      summary: `Updated scoped properties for ${org.name} (${org.propertyIds.length} properties)`,
    });
    this.saveState();
    return org;
  }

  public createOrgApiKey(input: {
    actorUserId: string;
    orgId: string;
    label: string;
    scopes: SaaSOrgApiKey['scopes'];
  }): { apiKey: PublicSaaSOrgApiKey; rawSecretKey: string } {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error('Organization not found');
    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];

    const randomHex = crypto.randomBytes(18).toString('hex');
    const prefix = `akg_live_${randomHex.slice(0, 6)}`;
    const rawSecretKey = `${prefix}_${randomHex.slice(6)}`;
    const keyHash = crypto.createHash('sha256').update(rawSecretKey).digest('hex');
    const now = new Date().toISOString();

    const record: SaaSOrgApiKey = {
      keyId: `key-${crypto.randomBytes(4).toString('hex')}`,
      orgId: org.orgId,
      label: input.label.trim() || 'CI/CD Release Gate Key',
      prefix,
      keyHash,
      scopes:
        input.scopes && input.scopes.length > 0
          ? input.scopes
          : ['runs:trigger', 'verdicts:read'],
      createdBy: actor.email,
      createdAt: now,
      lastUsedAt: null,
      status: 'ACTIVE',
    };

    if (!this.state.apiKeys[org.orgId]) {
      this.state.apiKeys[org.orgId] = [];
    }
    this.state.apiKeys[org.orgId].unshift(record);

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'API_KEY_CREATED',
      summary: `Created org-scoped API key "${record.label}" (${record.prefix}...)`,
    });
    this.saveState();

    return {
      apiKey: toPublicApiKey(record),
      rawSecretKey,
    };
  }

  public revokeOrgApiKey(input: {
    actorUserId: string;
    orgId: string;
    keyId: string;
  }): boolean {
    const keys = this.state.apiKeys[input.orgId] || [];
    const target = keys.find((k) => k.keyId === input.keyId);
    if (!target) return false;
    target.status = 'REVOKED';

    const actor =
      this.findUserByIdentifier(input.actorUserId) ||
      this.state.users['usr-01-principal'];
    this.recordAudit({
      orgId: input.orgId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: 'API_KEY_REVOKED',
      summary: `Revoked API key "${target.label}" (${target.prefix}...)`,
    });
    this.saveState();
    return true;
  }

  public listDemoPersonas(): Array<{
    userId: string;
    handle: string;
    email: string;
    displayName: string;
    jobTitle: string;
    defaultOrgId: string;
    role: SaaSOrgRole;
  }> {
    return Object.values(this.state.users).map((u) => {
      const role =
        this.state.memberships[u.defaultOrgId]?.[u.userId]?.role || 'VIEWER';
      return {
        userId: u.userId,
        handle: u.handle,
        email: u.email,
        displayName: u.displayName,
        jobTitle: u.jobTitle,
        defaultOrgId: u.defaultOrgId,
        role,
      };
    });
  }

  public getDefaultContext(userId = 'usr-01-principal', orgId?: string): SaaSSessionContext {
    return this.buildSessionContext(userId, orgId);
  }

  private recordAudit(event: Omit<SaaSAuditEvent, 'id' | 'at'>): void {
    this.state.auditLogs.unshift({
      ...event,
      id: `aud-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      at: new Date().toISOString(),
    });
    if (this.state.auditLogs.length > 200) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 200);
    }
  }
}

export const defaultSaaSTenantManager = new SaaSTenantManager();
