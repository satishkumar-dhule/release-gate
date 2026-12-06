import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_TEMPLATE_CONFIG } from '../config/template.config';
import { hashUserPassword, verifyUserPassword } from './userManager';

const IS_BROWSER = typeof window !== 'undefined';

function randomHex(byteCount: number): string {
  if (!IS_BROWSER) {
    return crypto.randomBytes(byteCount).toString('hex');
  }
  const bytes = new Uint8Array(byteCount);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sha256Hex(input: string): string {
  if (!IS_BROWSER) {
    return crypto.createHash('sha256').update(input).digest('hex');
  }
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).repeat(4);
}

export type SaaSOrgRole = 'OWNER' | 'ADMIN' | 'RELEASE_ENGINEER' | 'VIEWER';
export type SaaSPlanTier = 'FREE' | 'PRO' | 'ENTERPRISE';

export interface SaaSUserRecord {
  userId: string;
  handle: string;
  email: string;
  displayName: string;
  jobTitle: string;
  avatarUrl?: string;
  authProvider: 'credentials' | 'google' | 'LOCAL' | 'GOOGLE' | 'SSO';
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
  handle?: string;
  email?: string;
  displayName?: string;
  role: SaaSOrgRole;
  joinedAt: string;
  invitedBy?: string;
  status?: 'ACTIVE' | 'INVITED';
  orgId?: string;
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
  isSuperAdminGodMode?: boolean;
  organizations: Array<
    SaaSOrganization & {
      memberRole: SaaSOrgRole;
      memberCount: number;
      isUnassigned?: boolean;
    }
  >;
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
    | 'superadmin:god_mode'
    | 'superadmin:reset_quotas'
    | 'superadmin:change_plan_tier'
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
  isSuperAdminGodMode?: boolean;
  superAdminUsername?: string;
}

const PLAN_QUOTAS: Record<
  SaaSPlanTier,
  { maxProperties: number; maxDailyRuns: number; maxMonthlyAiEvaluations: number }
> = {
  FREE: {
    maxProperties: 2,
    maxDailyRuns: 15,
    maxMonthlyAiEvaluations: 30,
  },
  PRO: {
    maxProperties: 5,
    maxDailyRuns: 100,
    maxMonthlyAiEvaluations: 300,
  },
  ENTERPRISE: {
    maxProperties: 15,
    maxDailyRuns: 500,
    maxMonthlyAiEvaluations: 1500,
  },
};

export function getRolePermissions(
  role: SaaSOrgRole,
  isSuperAdminGodMode = false
): SaaSSessionContext['permissions'] {
  if (isSuperAdminGodMode) {
    return [
      'org:manage_billing',
      'org:manage_members',
      'org:manage_api_keys',
      'properties:write',
      'runs:trigger',
      'waivers:accept',
      'verdicts:read',
      'superadmin:god_mode',
      'superadmin:reset_quotas',
      'superadmin:change_plan_tier',
    ];
  }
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

export function slugifyOrgName(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'workspace-org'
  );
}

export interface PasswordStrengthReport {
  score: number;
  maxScore: 5;
  level: 'weak' | 'fair' | 'good' | 'strong';
  isValid: boolean;
  rules: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  unmetRules: string[];
}

export function evaluatePasswordStrength(password: string): PasswordStrengthReport {
  const raw = String(password || '');
  const rules = {
    minLength: raw.length >= 8 && raw.length <= 128,
    hasUppercase: /[A-Z]/.test(raw),
    hasLowercase: /[a-z]/.test(raw),
    hasNumber: /[0-9]/.test(raw),
    hasSpecial: /[^A-Za-z0-9]/.test(raw),
  };

  const unmetRules: string[] = [];
  if (!rules.minLength) unmetRules.push('At least 8 characters');
  if (!rules.hasUppercase) unmetRules.push('At least 1 uppercase letter (A-Z)');
  if (!rules.hasLowercase) unmetRules.push('At least 1 lowercase letter (a-z)');
  if (!rules.hasNumber) unmetRules.push('At least 1 number (0-9)');
  if (!rules.hasSpecial) unmetRules.push('At least 1 special character (!@#$%^&*)');

  const score = Object.values(rules).filter(Boolean).length;
  const level: PasswordStrengthReport['level'] =
    score <= 2 ? 'weak' : score === 3 ? 'fair' : score === 4 ? 'good' : 'strong';

  return {
    score,
    maxScore: 5,
    level,
    isValid: score === 5,
    rules,
    unmetRules,
  };
}

export type RegistrationFieldKey =
  | 'userId'
  | 'email'
  | 'displayName'
  | 'orgName'
  | 'password'
  | 'confirmPassword';

const RESERVED_USER_HANDLES = new Set([
  'admin',
  'root',
  'system',
  'api',
  'null',
  'undefined',
  'support',
  'security',
  'owner',
  'billing',
]);

const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,24}$/;
const STRICT_USER_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,30}[a-zA-Z0-9]$/;

export function validateSaaSRegistrationInput(input: {
  userId?: string;
  email?: string;
  displayName?: string;
  orgName?: string;
  password?: string;
  confirmPassword?: string;
}): {
  valid: boolean;
  fieldErrors: Partial<Record<RegistrationFieldKey, string>>;
  firstError?: string;
  passwordReport: PasswordStrengthReport;
} {
  const fieldErrors: Partial<Record<RegistrationFieldKey, string>> = {};
  const rawUserId = String(input.userId || '').trim();
  const cleanHandle = rawUserId.toLowerCase();
  const rawEmail = String(input.email || '').trim().toLowerCase();
  const rawName = String(input.displayName || '').trim();
  const rawOrg = String(input.orgName || '').trim();
  const rawPass = String(input.password || '');

  if (!rawUserId) {
    fieldErrors.userId = 'User ID / Handle is required (e.g., alex-sre-01).';
  } else if (rawUserId.length < 3 || rawUserId.length > 32) {
    fieldErrors.userId = 'User ID must be between 3 and 32 characters.';
  } else if (!STRICT_USER_ID_REGEX.test(rawUserId)) {
    fieldErrors.userId =
      'User ID must start and end with a letter/number and contain only letters, numbers, hyphens, or underscores.';
  } else if (RESERVED_USER_HANDLES.has(cleanHandle)) {
    fieldErrors.userId = `"${cleanHandle}" is a reserved system identifier. Choose a unique handle (e.g., ${cleanHandle}-sre).`;
  }

  if (!rawEmail) {
    fieldErrors.email = 'Work email address is required.';
  } else if (rawEmail.length > 254 || !STRICT_EMAIL_REGEX.test(rawEmail)) {
    fieldErrors.email = 'Enter a valid email address (e.g., engineer@company.com).';
  } else {
    const domainPart = rawEmail.split('@')[1] || '';
    if (
      domainPart.startsWith('.') ||
      domainPart.endsWith('.') ||
      domainPart.includes('..') ||
      ['example.com', 'test.test', 'invalid.invalid'].includes(domainPart)
    ) {
      fieldErrors.email = 'Please use a real work or personal email domain.';
    }
  }

  if (!rawName) {
    fieldErrors.displayName = 'Full name is required.';
  } else if (rawName.length < 2 || rawName.length > 80) {
    fieldErrors.displayName = 'Full name must be between 2 and 80 characters.';
  }

  if (!rawOrg) {
    fieldErrors.orgName = 'Organization name is required.';
  } else if (rawOrg.length < 3 || rawOrg.length > 80) {
    fieldErrors.orgName = 'Organization name must be between 3 and 80 characters.';
  }

  const passwordReport = evaluatePasswordStrength(rawPass);
  if (!rawPass) {
    fieldErrors.password = 'Password is required.';
  } else if (!passwordReport.isValid) {
    fieldErrors.password = `Password must include: ${passwordReport.unmetRules.join(', ')}.`;
  }

  if (input.confirmPassword !== undefined) {
    if (!input.confirmPassword) {
      fieldErrors.confirmPassword = 'Please confirm your password.';
    } else if (input.confirmPassword !== rawPass) {
      fieldErrors.confirmPassword = 'Passwords do not match.';
    }
  }

  const firstError = Object.values(fieldErrors)[0];
  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    firstError,
    passwordReport,
  };
}

export function validateSaaSLoginInput(input: {
  identifier?: string;
  password?: string;
}): {
  valid: boolean;
  fieldErrors: Partial<Record<'identifier' | 'password', string>>;
  firstError?: string;
} {
  const fieldErrors: Partial<Record<'identifier' | 'password', string>> = {};
  const rawId = String(input.identifier || '').trim();
  const rawPass = String(input.password || '');

  if (!rawId) {
    fieldErrors.identifier = 'Enter your User ID / Handle or Work Email address.';
  } else if (rawId.includes('@')) {
    if (!STRICT_EMAIL_REGEX.test(rawId)) {
      fieldErrors.identifier = 'Enter a valid email address (e.g., name@company.com).';
    }
  } else if (rawId.length < 3 || !STRICT_USER_ID_REGEX.test(rawId)) {
    fieldErrors.identifier =
      'User ID / Handle must be at least 3 characters (letters, numbers, hyphens, or underscores).';
  }

  if (!rawPass) {
    fieldErrors.password = 'Enter your account password.';
  } else if (rawPass.length < 6) {
    fieldErrors.password = 'Password must be at least 6 characters.';
  }

  const firstError = Object.values(fieldErrors)[0];
  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    firstError,
  };
}

export class SaaSTenantManager {
  private state: PersistedSaaSTenantState;
  private sessions = new Map<string, ActiveSessionTokenRecord>();
  private persistFilePath: string | null;

  constructor(persistFilePath?: string | null) {
    const baseDataDir = !IS_BROWSER
      ? process.env.DATA_DIR || path.join(process.cwd(), '.data')
      : '';
    this.persistFilePath = IS_BROWSER
      ? null
      : persistFilePath === undefined
      ? path.join(baseDataDir, 'saas-tenants.json')
      : persistFilePath;
    this.state = this.loadOrSeedState();
  }

  private loadOrSeedState(): PersistedSaaSTenantState {
    if (!IS_BROWSER && this.persistFilePath && fs.existsSync(this.persistFilePath)) {
      try {
        const raw = fs.readFileSync(this.persistFilePath, 'utf8');
        const parsed = JSON.parse(raw) as PersistedSaaSTenantState;
        const hasLegacyDummyUsers = Boolean(
          parsed?.users?.['usr-02-sre-oncall'] ||
            parsed?.users?.['usr-03-qa-auditor']
        );
        if (
          parsed &&
          parsed.users &&
          parsed.organizations &&
          parsed.memberships &&
          !hasLegacyDummyUsers
        ) {
          for (const org of Object.values(parsed.organizations)) {
            const tierQuotas = PLAN_QUOTAS[org.planTier || 'PRO'];
            if (tierQuotas && org.quotas) {
              org.quotas.maxProperties = tierQuotas.maxProperties;
              org.quotas.maxDailyRuns = tierQuotas.maxDailyRuns;
              org.quotas.maxMonthlyAiEvaluations = tierQuotas.maxMonthlyAiEvaluations;
            }
          }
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
    if (IS_BROWSER || !this.persistFilePath) return;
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
    const now = new Date().toISOString();
    const allPropIds = DEFAULT_TEMPLATE_CONFIG.properties.map((p) => p.id);

    const seedSecretBase =
      (!IS_BROWSER && process.env.SAAS_ADMIN_PASSCODE) ||
      `runtime_${randomHex(12)}`;
    const adminPass = hashUserPassword(seedSecretBase);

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
        lastLoginAt: null,
        loginCount: 0,
        passwordHash: adminPass.hash,
        passwordSalt: adminPass.salt,
      },
    };

    const organizations: Record<string, SaaSOrganization> = {
      'org-global-edge': {
        orgId: 'org-global-edge',
        slug: 'global-edge-prod',
        name: 'Global Edge Production Org',
        planTier: 'ENTERPRISE',
        ownerId: 'usr-01-principal',
        ssoEnforced: false,
        propertyIds: allPropIds,
        quotas: {
          ...PLAN_QUOTAS.ENTERPRISE,
          runsUsedToday: 0,
          aiEvaluationsUsedMonth: 0,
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
          invitedBy: 'usr-01-principal',
          status: 'ACTIVE',
        },
      },
    };

    const apiKeys: Record<string, SaaSOrgApiKey[]> = {
      'org-global-edge': [],
    };

    const auditLogs: SaaSAuditEvent[] = [];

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
   * Checks whether a user is an active member of a given organization.
   */
  public isUserMemberOfOrg(userIdOrEmail: string, orgIdOrSlug: string): boolean {
    const user = this.state.users[userIdOrEmail] || this.findUserByIdentifier(userIdOrEmail);
    const org = this.findOrganization(orgIdOrSlug);
    if (!user || !org) return false;
    const member = this.state.memberships[org.orgId]?.[user.userId];
    return Boolean(member && member.status === 'ACTIVE');
  }

  /**
   * Ensures a user who has zero allocated organizations receives an isolated personal sandbox
   * rather than leaking access to the root 'org-global-edge' organization.
   */
  private ensureIsolatedPersonalOrgForOrphanUser(user: SaaSUserRecord): SaaSOrganization {
    const personalOrgId = `org-personal-${user.handle}`;
    const existing = this.state.organizations[personalOrgId];
    const now = new Date().toISOString();
    if (existing) {
      if (!this.state.memberships[personalOrgId]) {
        this.state.memberships[personalOrgId] = {};
      }
      if (!this.state.memberships[personalOrgId][user.userId]) {
        this.state.memberships[personalOrgId][user.userId] = {
          userId: user.userId,
          handle: user.handle,
          email: user.email,
          displayName: user.displayName,
          role: 'OWNER',
          joinedAt: now,
          invitedBy: user.userId,
          status: 'ACTIVE',
        };
      }
      return existing;
    }

    const defaultProps = DEFAULT_TEMPLATE_CONFIG.properties
      .slice(0, PLAN_QUOTAS.FREE.maxProperties)
      .map((p) => p.id);
    const personalOrg: SaaSOrganization = {
      orgId: personalOrgId,
      slug: `personal-${user.handle}`,
      name: `${user.displayName} Personal Workspace`,
      planTier: 'FREE',
      ownerId: user.userId,
      ssoEnforced: false,
      propertyIds: defaultProps,
      quotas: {
        ...PLAN_QUOTAS.FREE,
        runsUsedToday: 0,
        aiEvaluationsUsedMonth: 0,
      },
      createdAt: now,
      updatedAt: now,
    };
    this.state.organizations[personalOrgId] = personalOrg;
    this.state.memberships[personalOrgId] = {
      [user.userId]: {
        userId: user.userId,
        handle: user.handle,
        email: user.email,
        displayName: user.displayName,
        role: 'OWNER',
        joinedAt: now,
        invitedBy: user.userId,
        status: 'ACTIVE',
      },
    };
    this.state.apiKeys[personalOrgId] = [];
    user.defaultOrgId = personalOrgId;
    this.saveState();
    return personalOrg;
  }

  /**
   * Builds a Super-Admin God Mode SaaS session context for the usual SaaS UI (`/`).
   * In God Mode, the Super-Admin sees EVERY organization in the platform (including
   * unallocated/unassigned orgs with 0 members), has OWNER + God Mode privileges
   * across all organizations, and can switch into and manage any organization.
   */
  public buildGodModeSessionContext(
    superAdminUsername = 'superadmin',
    preferredOrgId?: string
  ): SaaSSessionContext {
    const cleanAdmin = String(superAdminUsername || 'superadmin').trim() || 'superadmin';
    const allOrgs: Array<
      SaaSOrganization & {
        memberRole: SaaSOrgRole;
        memberCount: number;
        isUnassigned?: boolean;
      }
    > = Object.values(this.state.organizations).map((org) => {
      const orgMembersMap = this.state.memberships[org.orgId] || {};
      return {
        ...org,
        memberRole: 'OWNER' as SaaSOrgRole,
        memberCount: Object.keys(orgMembersMap).length,
        isUnassigned: !org.ownerId || org.ownerId === 'unassigned',
      };
    });

    const activeOrgEntry =
      (preferredOrgId &&
        allOrgs.find(
          (o) =>
            o.orgId === preferredOrgId ||
            o.slug.toLowerCase() === preferredOrgId.toLowerCase()
        )) ||
      allOrgs.find((o) => o.orgId === 'org-global-edge') ||
      allOrgs[0];

    const activeOrg = this.state.organizations[activeOrgEntry.orgId] || activeOrgEntry;
    const activeOrgMembers = Object.values(
      this.state.memberships[activeOrg.orgId] || {}
    );
    const activeOrgApiKeys = (this.state.apiKeys[activeOrg.orgId] || []).map(
      toPublicApiKey
    );
    const recentAuditLogs = this.state.auditLogs.slice(0, 50);

    const godModeUser: PublicSaaSUser = {
      userId: 'usr-superadmin-godmode',
      handle: cleanAdmin,
      email: `${cleanAdmin}@control-plane.release-gate.io`,
      displayName: `Super-Admin (${cleanAdmin}) · GOD MODE`,
      jobTitle: 'Platform Super-Admin (God Mode)',
      authProvider: 'credentials',
      status: 'ACTIVE',
      defaultOrgId: activeOrg.orgId,
      createdAt: new Date(0).toISOString(),
      lastLoginAt: new Date().toISOString(),
      loginCount: 1,
    };

    return {
      user: godModeUser,
      activeOrg,
      activeRole: 'OWNER',
      isSuperAdminGodMode: true,
      organizations: allOrgs,
      activeOrgMembers,
      activeOrgApiKeys,
      recentAuditLogs,
      permissions: getRolePermissions('OWNER', true),
    };
  }

  /**
   * Builds the full multi-tenant SaaS session context for a user and active organization.
   * Strictly returns ONLY organizations to which a regular user has an explicit active membership,
   * or delegates to `buildGodModeSessionContext` when `userId === 'usr-superadmin-godmode'`.
   */
  public buildSessionContext(userId: string, preferredOrgId?: string): SaaSSessionContext {
    if (userId === 'usr-superadmin-godmode') {
      return this.buildGodModeSessionContext('superadmin', preferredOrgId);
    }
    const user =
      this.state.users[userId] ||
      this.findUserByIdentifier(userId) ||
      this.state.users['usr-01-principal'];

    const userOrgs: Array<
      SaaSOrganization & {
        memberRole: SaaSOrgRole;
        memberCount: number;
        isUnassigned?: boolean;
      }
    > = [];
    for (const org of Object.values(this.state.organizations)) {
      const orgMembersMap = this.state.memberships[org.orgId] || {};
      const membership = orgMembersMap[user.userId];
      if (membership && membership.status === 'ACTIVE') {
        userOrgs.push({
          ...org,
          memberRole: membership.role,
          memberCount: Object.keys(orgMembersMap).length,
          isUnassigned: !org.ownerId || org.ownerId === 'unassigned',
        });
      }
    }

    if (userOrgs.length === 0) {
      const isolatedOrg = this.ensureIsolatedPersonalOrgForOrphanUser(user);
      const orgMembersMap = this.state.memberships[isolatedOrg.orgId] || {};
      userOrgs.push({
        ...isolatedOrg,
        memberRole: 'OWNER',
        memberCount: Object.keys(orgMembersMap).length,
        isUnassigned: false,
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
      isSuperAdminGodMode: false,
      organizations: userOrgs,
      activeOrgMembers,
      activeOrgApiKeys,
      recentAuditLogs,
      permissions: getRolePermissions(activeRole, false),
    };
  }

  /**
   * Checks real-time availability of User ID/Handle, Email, and Organization Slug before registration.
   */
  public checkIdentifierAvailability(input: {
    userId?: string;
    email?: string;
    orgName?: string;
  }): {
    userIdAvailable: boolean;
    emailAvailable: boolean;
    orgSlugAvailable: boolean;
    normalizedUserId: string;
    normalizedHandle: string;
    normalizedOrgSlug: string;
    fieldErrors: Partial<Record<RegistrationFieldKey, string>>;
  } {
    const rawHandle = String(input.userId || '')
      .trim()
      .toLowerCase();
    const normalizedHandle = rawHandle.replace(/[^a-z0-9._-]/g, '-');
    const normalizedUserId = normalizedHandle
      ? normalizedHandle.startsWith('usr-')
        ? normalizedHandle
        : `usr-${normalizedHandle}`
      : '';
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const normalizedOrgSlug = input.orgName ? slugifyOrgName(input.orgName) : '';

    const fieldErrors: Partial<Record<RegistrationFieldKey, string>> = {};

    let userIdAvailable = true;
    if (rawHandle) {
      if (rawHandle.length < 3 || !STRICT_USER_ID_REGEX.test(rawHandle)) {
        userIdAvailable = false;
        fieldErrors.userId =
          'User ID must be 3–32 characters (letters, numbers, hyphens, underscores).';
      } else if (RESERVED_USER_HANDLES.has(rawHandle)) {
        userIdAvailable = false;
        fieldErrors.userId = `"${rawHandle}" is a reserved system identifier.`;
      } else if (
        this.findUserByIdentifier(rawHandle) ||
        this.findUserByIdentifier(normalizedUserId)
      ) {
        userIdAvailable = false;
        fieldErrors.userId = `User ID "${rawHandle}" is already taken.`;
      }
    }

    let emailAvailable = true;
    if (cleanEmail) {
      if (!STRICT_EMAIL_REGEX.test(cleanEmail)) {
        emailAvailable = false;
        fieldErrors.email = 'Enter a valid email address (e.g., engineer@company.com).';
      } else if (this.findUserByIdentifier(cleanEmail)) {
        emailAvailable = false;
        fieldErrors.email = `An account with email "${cleanEmail}" is already registered.`;
      }
    }

    const orgSlugAvailable = normalizedOrgSlug
      ? !Object.values(this.state.organizations).some(
          (o) => o.slug.toLowerCase() === normalizedOrgSlug
        )
      : true;

    return {
      userIdAvailable,
      emailAvailable,
      orgSlugAvailable,
      normalizedUserId,
      normalizedHandle,
      normalizedOrgSlug,
      fieldErrors,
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
    fieldErrors?: Partial<Record<'identifier' | 'password', string>>;
  } {
    const loginValidation = validateSaaSLoginInput({
      identifier: input.identifier,
      password: input.password,
    });
    if (!loginValidation.valid) {
      return {
        authenticated: false,
        error: loginValidation.firstError || 'Invalid sign-in input.',
        fieldErrors: loginValidation.fieldErrors,
      };
    }

    const user = this.findUserByIdentifier(input.identifier);
    if (!user) {
      return {
        authenticated: false,
        error: `No account found matching User ID or Email "${input.identifier}".`,
        fieldErrors: {
          identifier: `No registered account matches "${input.identifier}". Check your User ID / Email or create a new account.`,
        },
      };
    }
    if (user.status !== 'ACTIVE') {
      return {
        authenticated: false,
        error: `Account "${user.userId}" is suspended. Contact your organization owner.`,
        fieldErrors: {
          identifier: `Account "${user.userId}" is suspended.`,
        },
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
        error: 'Incorrect password for the specified User ID / Email.',
        fieldErrors: {
          password: 'Incorrect password. Please try again.',
        },
      };
    }

    const now = new Date().toISOString();
    user.lastLoginAt = now;
    user.loginCount += 1;

    const context = this.buildSessionContext(user.userId, input.preferredOrgId);
    const token = `akg_saas_${randomHex(24)}`;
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
   * and provisions a dedicated Organization workspace after strict field & password complexity validation.
   */
  public registerAccountAndOrg(input: {
    userId: string;
    email: string;
    displayName: string;
    password: string;
    confirmPassword?: string;
    orgName?: string;
    planTier?: SaaSPlanTier;
    jobTitle?: string;
  }): {
    authenticated: boolean;
    sessionToken?: string;
    context?: SaaSSessionContext;
    error?: string;
    fieldErrors?: Partial<Record<RegistrationFieldKey, string>>;
  } {
    const resolvedOrgName =
      (input.orgName || '').trim() ||
      `${(input.displayName || input.userId || '').trim()} Edge Workspace`;

    const validation = validateSaaSRegistrationInput({
      userId: input.userId,
      email: input.email,
      displayName: input.displayName || input.userId,
      orgName: resolvedOrgName,
      password: input.password,
      confirmPassword: input.confirmPassword,
    });

    if (!validation.valid) {
      return {
        authenticated: false,
        error: validation.firstError || 'Please fix the highlighted validation errors.',
        fieldErrors: validation.fieldErrors,
      };
    }

    const cleanHandle = String(input.userId || '')
      .trim()
      .toLowerCase();
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const userId = cleanHandle.startsWith('usr-') ? cleanHandle : `usr-${cleanHandle}`;

    const duplicateErrors: Partial<Record<RegistrationFieldKey, string>> = {};
    if (this.findUserByIdentifier(cleanHandle) || this.findUserByIdentifier(userId)) {
      duplicateErrors.userId = `User ID "${cleanHandle}" is already registered. Choose another handle or sign in.`;
    }
    if (this.findUserByIdentifier(cleanEmail)) {
      duplicateErrors.email = `Email "${cleanEmail}" is already registered. Please sign in instead.`;
    }
    if (Object.keys(duplicateErrors).length > 0) {
      return {
        authenticated: false,
        error: Object.values(duplicateErrors)[0],
        fieldErrors: duplicateErrors,
      };
    }

    const now = new Date().toISOString();
    const orgName = resolvedOrgName;
    const orgSlug = slugifyOrgName(orgName);
    const orgId = `org-${orgSlug}-${randomHex(2)}`;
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
        runsUsedToday: 0,
        aiEvaluationsUsedMonth: 0,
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
    const token = `akg_saas_${randomHex(24)}`;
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
   * New Google users receive their own isolated organization rather than being auto-added
   * to existing users' organizations.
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
      const orgSlug = `${handleBase}-workspace`;
      const orgId = `org-${orgSlug}-${randomHex(2)}`;
      const randomPass = hashUserPassword(randomHex(16));
      const defaultProps = DEFAULT_TEMPLATE_CONFIG.properties
        .slice(0, PLAN_QUOTAS.PRO.maxProperties)
        .map((p) => p.id);

      user = {
        userId,
        handle: handleBase,
        email: cleanEmail,
        displayName: input.displayName || handleBase,
        jobTitle: 'Cloud Release Engineer',
        avatarUrl: input.photoURL,
        authProvider: 'google',
        status: 'ACTIVE',
        defaultOrgId: orgId,
        createdAt: now,
        lastLoginAt: now,
        loginCount: 1,
        passwordHash: randomPass.hash,
        passwordSalt: randomPass.salt,
      };
      this.state.users[userId] = user;

      const googleOrg: SaaSOrganization = {
        orgId,
        slug: orgSlug,
        name: `${user.displayName} Workspace`,
        planTier: 'PRO',
        ownerId: userId,
        ssoDomain: cleanEmail.split('@')[1],
        ssoEnforced: false,
        propertyIds: defaultProps,
        quotas: {
          ...PLAN_QUOTAS.PRO,
          runsUsedToday: 0,
          aiEvaluationsUsedMonth: 0,
        },
        createdAt: now,
        updatedAt: now,
      };
      this.state.organizations[orgId] = googleOrg;
      this.state.memberships[orgId] = {
        [userId]: {
          userId,
          handle: user.handle,
          email: user.email,
          displayName: user.displayName,
          role: 'OWNER',
          joinedAt: now,
          invitedBy: 'google-sso',
          status: 'ACTIVE',
        },
      };
      this.state.apiKeys[orgId] = [];
    } else {
      user.lastLoginAt = now;
      user.loginCount += 1;
      if (input.photoURL) user.avatarUrl = input.photoURL;
    }

    const context = this.buildSessionContext(user.userId);
    const token = `akg_saas_${randomHex(24)}`;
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

  /**
   * Issues a Super-Admin God Mode SaaS session for the usual SaaS UI (`/`).
   * Gives the Super-Admin visibility of all organizations (including unassigned ones)
   * and full OWNER + God Mode privileges across every organization.
   */
  public loginAsSuperAdminGodMode(input: {
    username: string;
    preferredOrgId?: string;
  }): {
    authenticated: true;
    sessionToken: string;
    context: SaaSSessionContext;
    isSuperAdminGodMode: true;
  } {
    const cleanAdmin = String(input.username || 'superadmin').trim() || 'superadmin';
    const context = this.buildGodModeSessionContext(cleanAdmin, input.preferredOrgId);
    const token = `akg_saas_godmode_${randomHex(24)}`;
    this.sessions.set(token, {
      token,
      userId: 'usr-superadmin-godmode',
      activeOrgId: context.activeOrg.orgId,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
      isSuperAdminGodMode: true,
      superAdminUsername: cleanAdmin,
    });

    this.recordAudit({
      orgId: context.activeOrg.orgId,
      actorUserId: 'usr-superadmin-godmode',
      actorEmail: context.user.email,
      action: 'USER_LOGIN',
      summary: `Super-Admin (${cleanAdmin}) authenticated into usual SaaS UI in GOD MODE (${context.organizations.length} total organizations accessible)`,
    });
    this.saveState();

    return {
      authenticated: true,
      sessionToken: token,
      context,
      isSuperAdminGodMode: true,
    };
  }

  public isSuperAdminGodModeToken(token?: string | null): boolean {
    if (!token) return false;
    const rec = this.sessions.get(token);
    if (!rec) return false;
    if (Date.now() > rec.expiresAt) {
      this.sessions.delete(token);
      return false;
    }
    return Boolean(rec.isSuperAdminGodMode);
  }

  public resolveSessionContext(token?: string | null): SaaSSessionContext | null {
    if (!token) return null;
    const rec = this.sessions.get(token);
    if (!rec) return null;
    if (Date.now() > rec.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    if (rec.isSuperAdminGodMode) {
      return this.buildGodModeSessionContext(
        rec.superAdminUsername || 'superadmin',
        rec.activeOrgId
      );
    }
    return this.buildSessionContext(rec.userId, rec.activeOrgId);
  }

  public switchOrganization(
    tokenOrUserId: string,
    targetOrgId: string
  ): SaaSSessionContext | null {
    const session = this.sessions.get(tokenOrUserId);
    const isGodMode =
      Boolean(session?.isSuperAdminGodMode) ||
      tokenOrUserId === 'usr-superadmin-godmode';

    const org = this.findOrganization(targetOrgId);
    if (!org) return null;

    if (isGodMode) {
      const adminUsername = session?.superAdminUsername || 'superadmin';
      if (session) {
        session.activeOrgId = org.orgId;
      }
      this.recordAudit({
        orgId: org.orgId,
        actorUserId: 'usr-superadmin-godmode',
        actorEmail: `${adminUsername}@control-plane.release-gate.io`,
        action: 'ORG_SWITCHED',
        summary: `Super-Admin (GOD MODE) switched active workspace to ${org.name} (${org.planTier})`,
      });
      this.saveState();
      return this.buildGodModeSessionContext(adminUsername, org.orgId);
    }

    const userId = session ? session.userId : tokenOrUserId;
    const user = this.findUserByIdentifier(userId);
    if (!user) return null;

    const member = this.state.memberships[org.orgId]?.[user.userId];
    if (!member || member.status !== 'ACTIVE') {
      throw new Error(`User ${user.userId} is not a member of organization ${org.name}`);
    }

    user.defaultOrgId = org.orgId;
    if (session) {
      session.activeOrgId = org.orgId;
    }

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: user.userId,
      actorEmail: user.email,
      action: 'ORG_SWITCHED',
      summary: `Switched active workspace to ${org.name} (${org.planTier})`,
    });
    this.saveState();
    return this.buildSessionContext(user.userId, org.orgId);
  }

  /**
   * Self-service organization creation by a logged-in SaaS user.
   * The creator user becomes OWNER of the organization.
   * When invoked by Super-Admin in God Mode (`actorUserId === 'usr-superadmin-godmode'`),
   * creates an unallocated organization in the Super-Admin pool (`ownerId: 'unassigned'`,
   * `memberships: {}`) so regular users do not auto-inherit it while God Mode immediately sees it.
   */
  public createOrganization(input: {
    actorUserId: string;
    name: string;
    slug?: string;
    planTier: SaaSPlanTier;
    propertyIds?: string[];
    ssoDomain?: string;
  }): SaaSOrganization {
    if (
      input.actorUserId === 'usr-superadmin-godmode' ||
      input.actorUserId === 'superadmin'
    ) {
      return this.createOrganizationByAdmin({
        name: input.name,
        slug: input.slug,
        planTier: input.planTier,
        ownerUserId: 'unassigned',
        propertyIds: input.propertyIds,
        ssoDomain: input.ssoDomain,
      });
    }
    const actor = this.findUserByIdentifier(input.actorUserId);
    if (!actor) {
      throw new Error(
        `Authenticated user "${input.actorUserId}" not found. Super-Admin must use createOrganizationByAdmin.`
      );
    }
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Organization name is required.');
    }
    const slug = slugifyOrgName(input.slug || cleanName);
    const orgId = `org-${slug}-${randomHex(2)}`;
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
    isSuperAdminGodMode?: boolean;
  }): SaaSOrgMember {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error(`Organization ${input.orgId} not found`);

    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    let actorId = 'usr-superadmin-godmode';
    let actorEmail = 'superadmin@control-plane.release-gate.io';
    if (!isGodMode) {
      const actor = this.findUserByIdentifier(input.actorUserId);
      if (!actor) {
        throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
      }
      const actorMembership = this.state.memberships[input.orgId]?.[actor.userId];
      if (!actorMembership || !['OWNER', 'ADMIN'].includes(actorMembership.role)) {
        throw new Error('Only OWNER or ADMIN roles can invite organization members.');
      }
      actorId = actor.userId;
      actorEmail = actor.email;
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
      const defaultPass = hashUserPassword(randomHex(16));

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

    const wasUnassigned = !org.ownerId || org.ownerId === 'unassigned';
    const effectiveRole = wasUnassigned && input.role === 'OWNER' ? 'OWNER' : input.role;
    if (effectiveRole === 'OWNER' || wasUnassigned) {
      org.ownerId = targetUser.userId;
    }

    const member: SaaSOrgMember = {
      userId: targetUser.userId,
      handle: targetUser.handle,
      email: targetUser.email,
      displayName: input.displayName?.trim() || targetUser.displayName,
      role: effectiveRole,
      joinedAt: now,
      invitedBy: actorId,
      status: 'ACTIVE',
    };

    this.state.memberships[org.orgId][targetUser.userId] = member;
    this.recordAudit({
      orgId: org.orgId,
      actorUserId: actorId,
      actorEmail,
      action: 'MEMBER_INVITED',
      summary: `Added ${member.displayName} (${member.userId} / ${member.email}) as ${member.role}${
        isGodMode ? ' [GOD MODE]' : ''
      }`,
    });
    this.saveState();
    return member;
  }

  public updateMemberRole(input: {
    actorUserId: string;
    orgId: string;
    targetUserId: string;
    nextRole: SaaSOrgRole;
    isSuperAdminGodMode?: boolean;
  }): SaaSOrgMember {
    const orgMembers = this.state.memberships[input.orgId];
    if (!orgMembers) throw new Error('Organization not found');
    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    let actorId = 'usr-superadmin-godmode';
    let actorEmail = 'superadmin@control-plane.release-gate.io';
    if (!isGodMode) {
      const actor = this.findUserByIdentifier(input.actorUserId);
      if (!actor) throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
      const actorRole = orgMembers[actor.userId]?.role;
      if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
        throw new Error('Insufficient permissions to update member roles.');
      }
      actorId = actor.userId;
      actorEmail = actor.email;
    }

    const target = orgMembers[input.targetUserId];
    if (!target) throw new Error('Target member not found in organization.');

    target.role = input.nextRole;
    if (input.nextRole === 'OWNER' && this.state.organizations[input.orgId]) {
      this.state.organizations[input.orgId].ownerId = target.userId;
    }
    this.recordAudit({
      orgId: input.orgId,
      actorUserId: actorId,
      actorEmail,
      action: 'MEMBER_ROLE_UPDATED',
      summary: `Updated ${target.handle} (${target.email}) role to ${input.nextRole}${
        isGodMode ? ' [GOD MODE]' : ''
      }`,
    });
    this.saveState();
    return target;
  }

  public removeMember(input: {
    actorUserId: string;
    orgId: string;
    targetUserId: string;
    isSuperAdminGodMode?: boolean;
  }): boolean {
    const org = this.state.organizations[input.orgId];
    const orgMembers = this.state.memberships[input.orgId];
    if (!org || !orgMembers) return false;
    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    if (isGodMode) {
      this.deallocateUserFromOrgByAdmin({
        orgId: input.orgId,
        userIdOrEmail: input.targetUserId,
      });
      return true;
    }

    const actor = this.findUserByIdentifier(input.actorUserId);
    if (!actor) throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
    const actorRole = orgMembers[actor.userId]?.role;
    if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
      throw new Error('Insufficient permissions to remove organization members.');
    }
    if (org.ownerId === input.targetUserId) {
      throw new Error('Cannot remove the primary Organization Owner.');
    }

    const target = orgMembers[input.targetUserId];
    if (!target) return false;
    delete orgMembers[input.targetUserId];

    const removedUser = this.state.users[input.targetUserId];
    if (removedUser && removedUser.defaultOrgId === input.orgId) {
      const nextOrg = Object.values(this.state.organizations).find(
        (o) => Boolean(this.state.memberships[o.orgId]?.[removedUser.userId])
      );
      removedUser.defaultOrgId = nextOrg ? nextOrg.orgId : '';
    }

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
    isSuperAdminGodMode?: boolean;
  }): SaaSOrganization {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error('Organization not found');
    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    let actorId = 'usr-superadmin-godmode';
    let actorEmail = 'superadmin@control-plane.release-gate.io';
    if (!isGodMode) {
      const actor = this.findUserByIdentifier(input.actorUserId);
      if (!actor) throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
      const actorRole = this.state.memberships[input.orgId]?.[actor.userId]?.role;
      if (!actorRole || actorRole === 'VIEWER') {
        throw new Error('Insufficient permissions to modify organization properties.');
      }
      actorId = actor.userId;
      actorEmail = actor.email;
    }

    const maxProps = org.quotas.maxProperties;
    org.propertyIds = Array.from(new Set(input.propertyIds)).slice(0, maxProps);
    org.updatedAt = new Date().toISOString();

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: actorId,
      actorEmail,
      action: 'ORG_PROPERTIES_UPDATED',
      summary: `Updated scoped properties for ${org.name} (${org.propertyIds.length} properties)${
        isGodMode ? ' [GOD MODE]' : ''
      }`,
    });
    this.saveState();
    return org;
  }

  public createOrgApiKey(input: {
    actorUserId: string;
    orgId: string;
    label: string;
    scopes: SaaSOrgApiKey['scopes'];
    isSuperAdminGodMode?: boolean;
  }): { apiKey: PublicSaaSOrgApiKey; rawSecretKey: string } {
    const org = this.state.organizations[input.orgId];
    if (!org) throw new Error('Organization not found');
    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    let actorId = 'usr-superadmin-godmode';
    let actorEmail = 'superadmin@control-plane.release-gate.io';
    if (!isGodMode) {
      const actor = this.findUserByIdentifier(input.actorUserId);
      if (!actor) throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
      const actorRole = this.state.memberships[input.orgId]?.[actor.userId]?.role;
      if (!actorRole || (actorRole !== 'OWNER' && actorRole !== 'ADMIN')) {
        throw new Error('Only OWNER or ADMIN members can create organization API keys.');
      }
      actorId = actor.userId;
      actorEmail = actor.email;
    }

    const rawHex = randomHex(18);
    const prefix = `akg_live_${rawHex.slice(0, 6)}`;
    const rawSecretKey = `${prefix}_${rawHex.slice(6)}`;
    const keyHash = sha256Hex(rawSecretKey);
    const now = new Date().toISOString();

    const record: SaaSOrgApiKey = {
      keyId: `key-${randomHex(4)}`,
      orgId: org.orgId,
      label: input.label.trim() || 'CI/CD Release Gate Key',
      prefix,
      keyHash,
      scopes:
        input.scopes && input.scopes.length > 0
          ? input.scopes
          : ['runs:trigger', 'verdicts:read'],
      createdBy: actorEmail,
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
      actorUserId: actorId,
      actorEmail,
      action: 'API_KEY_CREATED',
      summary: `Created org-scoped API key "${record.label}" (${record.prefix}...)${
        isGodMode ? ' [GOD MODE]' : ''
      }`,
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
    isSuperAdminGodMode?: boolean;
  }): boolean {
    const keys = this.state.apiKeys[input.orgId] || [];
    const target = keys.find((k) => k.keyId === input.keyId);
    if (!target) return false;
    const isGodMode =
      Boolean(input.isSuperAdminGodMode) ||
      input.actorUserId === 'usr-superadmin-godmode';

    let actorId = 'usr-superadmin-godmode';
    let actorEmail = 'superadmin@control-plane.release-gate.io';
    if (!isGodMode) {
      const actor = this.findUserByIdentifier(input.actorUserId);
      if (!actor) throw new Error(`Authenticated actor "${input.actorUserId}" not found.`);
      const actorRole = this.state.memberships[input.orgId]?.[actor.userId]?.role;
      if (!actorRole || (actorRole !== 'OWNER' && actorRole !== 'ADMIN')) {
        throw new Error('Only OWNER or ADMIN members can revoke organization API keys.');
      }
      actorId = actor.userId;
      actorEmail = actor.email;
    }
    target.status = 'REVOKED';

    this.recordAudit({
      orgId: input.orgId,
      actorUserId: actorId,
      actorEmail,
      action: 'API_KEY_REVOKED',
      summary: `Revoked API key "${target.label}" (${target.prefix}...)${
        isGodMode ? ' [GOD MODE]' : ''
      }`,
    });
    this.saveState();
    return true;
  }

  /**
   * Authenticates an org-scoped API key (`akg_live_...`) and resolves its bound workspace context.
   * Ensures that API keys are strictly bound to their workspace namespace.
   */
  public resolveApiKeyContext(rawSecretKey?: string | null): {
    org: SaaSOrganization;
    apiKey: PublicSaaSOrgApiKey;
    context: SaaSSessionContext;
  } | null {
    const cleanKey = String(rawSecretKey || '').trim();
    if (!cleanKey || !cleanKey.startsWith('akg_live_')) return null;
    const candidateHash = sha256Hex(cleanKey);

    for (const [orgId, keys] of Object.entries(this.state.apiKeys)) {
      const match = keys.find(
        (k) => k.status === 'ACTIVE' && k.keyHash === candidateHash
      );
      if (match) {
        const org = this.state.organizations[orgId];
        if (!org) return null;
        match.lastUsedAt = new Date().toISOString();
        this.saveState();
        const context = this.buildSessionContext(org.ownerId, org.orgId);
        return {
          org,
          apiKey: toPublicApiKey(match),
          context,
        };
      }
    }
    return null;
  }

  public findOrganization(orgIdOrSlug?: string | null): SaaSOrganization | null {
    const clean = String(orgIdOrSlug || '').trim().toLowerCase();
    if (!clean) return null;
    const direct = this.state.organizations[String(orgIdOrSlug || '').trim()];
    if (direct) return direct;
    for (const org of Object.values(this.state.organizations)) {
      if (
        org.orgId.toLowerCase() === clean ||
        org.slug.toLowerCase() === clean
      ) {
        return org;
      }
    }
    return null;
  }

  public listAllOrganizations(): SaaSOrganization[] {
    return Object.values(this.state.organizations);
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

  public quickSwitchPersona(input: {
    identifier: string;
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
        error: `Persona "${input.identifier}" not found.`,
      };
    }
    user.lastLoginAt = new Date().toISOString();
    user.loginCount += 1;
    const context = this.buildSessionContext(user.userId, input.preferredOrgId);
    const token = `akg_saas_${randomHex(24)}`;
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
      summary: `Switched active persona to ${user.handle} (${context.activeRole} in ${context.activeOrg.name})`,
    });
    this.saveState();
    return {
      authenticated: true,
      sessionToken: token,
      context,
    };
  }

  private recordAudit(event: Omit<SaaSAuditEvent, 'id' | 'at'>): void {
    this.state.auditLogs.unshift({
      ...event,
      id: `aud-${Date.now()}-${randomHex(2)}`,
      at: new Date().toISOString(),
    });
    if (this.state.auditLogs.length > 200) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 200);
    }
  }

  public incrementOrgQuotaUsage(params: {
    orgId: string;
    runsDelta?: number;
    aiEvaluationsDelta?: number;
    actorUserId?: string;
    actorEmail?: string;
    summary?: string;
  }): SaaSOrganization | null {
    const org = this.state.organizations[params.orgId];
    if (!org) return null;
    if (typeof params.runsDelta === 'number' && params.runsDelta !== 0) {
      org.quotas.runsUsedToday = Math.max(0, org.quotas.runsUsedToday + params.runsDelta);
    }
    if (typeof params.aiEvaluationsDelta === 'number' && params.aiEvaluationsDelta !== 0) {
      org.quotas.aiEvaluationsUsedMonth = Math.max(
        0,
        org.quotas.aiEvaluationsUsedMonth + params.aiEvaluationsDelta
      );
    }
    org.updatedAt = new Date().toISOString();
    if (params.summary) {
      this.recordAudit({
        orgId: org.orgId,
        actorUserId: params.actorUserId || org.ownerId,
        actorEmail: params.actorEmail || 'system@release-gate.local',
        action: 'ORG_PROPERTIES_UPDATED',
        summary: params.summary,
      });
    }
    this.saveState();
    return org;
  }

  public listAllSaaSUsers(): PublicSaaSUser[] {
    return Object.values(this.state.users).map(toPublicUser);
  }

  public getOrgMembersByAdmin(orgId: string): SaaSOrgMember[] {
    const org = this.findOrganization(orgId);
    if (!org) return [];
    return Object.values(this.state.memberships[org.orgId] || {});
  }

  public getUserAllocatedOrgsByAdmin(userIdOrEmail: string): Array<{
    orgId: string;
    name: string;
    slug: string;
    planTier: SaaSPlanTier;
    role: SaaSOrgRole;
    isOwner: boolean;
  }> {
    const user = this.findUserByIdentifier(userIdOrEmail);
    if (!user) return [];
    const out: Array<{
      orgId: string;
      name: string;
      slug: string;
      planTier: SaaSPlanTier;
      role: SaaSOrgRole;
      isOwner: boolean;
    }> = [];
    for (const org of Object.values(this.state.organizations)) {
      const m = this.state.memberships[org.orgId]?.[user.userId];
      if (m && m.status === 'ACTIVE') {
        out.push({
          orgId: org.orgId,
          name: org.name,
          slug: org.slug,
          planTier: org.planTier,
          role: m.role,
          isOwner: org.ownerId === user.userId || m.role === 'OWNER',
        });
      }
    }
    return out;
  }

  /**
   * Super-Admin organization provisioning.
   * When `ownerUserId` is omitted, empty, or `'unassigned'`, the organization is created
   * in an UNALLOCATED state (`ownerId: 'unassigned'`, `memberships: {}`) so NO existing
   * users automatically gain access or see it in their workspace switcher until Super-Admin
   * explicitly allocates a user to it.
   */
  public createOrganizationByAdmin(input: {
    name: string;
    slug?: string;
    planTier: SaaSPlanTier;
    ownerUserId?: string | null;
    propertyIds?: string[];
    ssoDomain?: string;
  }): SaaSOrganization {
    const cleanName = String(input.name || '').trim();
    if (!cleanName) {
      throw new Error('Organization name is required.');
    }
    const slug = slugifyOrgName(input.slug || cleanName);
    const orgId = `org-${slug}-${randomHex(2)}`;
    const now = new Date().toISOString();
    const tier: SaaSPlanTier = input.planTier || 'PRO';
    const maxProps = PLAN_QUOTAS[tier].maxProperties;
    const assignedProps = (
      input.propertyIds && input.propertyIds.length > 0
        ? input.propertyIds
        : DEFAULT_TEMPLATE_CONFIG.properties.map((p) => p.id)
    ).slice(0, maxProps);

    const rawOwnerInput = String(input.ownerUserId || '').trim();
    const isUnassigned =
      !rawOwnerInput ||
      rawOwnerInput.toLowerCase() === 'unassigned' ||
      rawOwnerInput.toLowerCase() === 'none';

    let resolvedOwner: SaaSUserRecord | null = null;
    if (!isUnassigned) {
      resolvedOwner = this.findUserByIdentifier(rawOwnerInput);
      if (!resolvedOwner) {
        throw new Error(`Target owner user "${rawOwnerInput}" not found.`);
      }
    }

    const newOrg: SaaSOrganization = {
      orgId,
      slug,
      name: cleanName,
      planTier: tier,
      ownerId: resolvedOwner ? resolvedOwner.userId : 'unassigned',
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
    this.state.memberships[orgId] = resolvedOwner
      ? {
          [resolvedOwner.userId]: {
            userId: resolvedOwner.userId,
            handle: resolvedOwner.handle,
            email: resolvedOwner.email,
            displayName: resolvedOwner.displayName,
            role: 'OWNER',
            joinedAt: now,
            invitedBy: 'superadmin',
            status: 'ACTIVE',
          },
        }
      : {};
    this.state.apiKeys[orgId] = [];

    this.recordAudit({
      orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'ORG_CREATED',
      summary: resolvedOwner
        ? `Super-Admin provisioned organization ${cleanName} (${tier}) and allocated to ${resolvedOwner.handle} (${resolvedOwner.email}) as OWNER`
        : `Super-Admin provisioned unallocated organization ${cleanName} (${tier} · held in Super-Admin unassigned pool)`,
    });
    this.saveState();
    return newOrg;
  }

  /**
   * Allocates an existing user to an organization with a specified role.
   * If the organization is currently `'unassigned'` or `role === 'OWNER'`, the user
   * also becomes the primary `ownerId` of the organization.
   */
  public allocateUserToOrgByAdmin(input: {
    orgId: string;
    userIdOrEmail: string;
    role?: SaaSOrgRole;
    makeDefaultOrg?: boolean;
  }): { org: SaaSOrganization; member: SaaSOrgMember } {
    const org = this.findOrganization(input.orgId);
    if (!org) {
      throw new Error(`Organization "${input.orgId}" not found.`);
    }
    const user = this.findUserByIdentifier(input.userIdOrEmail);
    if (!user) {
      throw new Error(`User "${input.userIdOrEmail}" not found.`);
    }

    if (!this.state.memberships[org.orgId]) {
      this.state.memberships[org.orgId] = {};
    }

    const wasUnassigned = !org.ownerId || org.ownerId === 'unassigned';
    const effectiveRole: SaaSOrgRole =
      input.role || (wasUnassigned ? 'OWNER' : 'ADMIN');
    const now = new Date().toISOString();

    if (effectiveRole === 'OWNER' || wasUnassigned) {
      // If promoting a new user to OWNER, demote previous owner (if any) to ADMIN
      if (org.ownerId && org.ownerId !== 'unassigned' && org.ownerId !== user.userId) {
        const prevOwnerMember = this.state.memberships[org.orgId][org.ownerId];
        if (prevOwnerMember && prevOwnerMember.role === 'OWNER') {
          prevOwnerMember.role = 'ADMIN';
        }
      }
      org.ownerId = user.userId;
    }

    const member: SaaSOrgMember = {
      userId: user.userId,
      handle: user.handle,
      email: user.email,
      displayName: user.displayName,
      role: wasUnassigned ? 'OWNER' : effectiveRole,
      joinedAt: this.state.memberships[org.orgId][user.userId]?.joinedAt || now,
      invitedBy: 'superadmin',
      status: 'ACTIVE',
    };

    this.state.memberships[org.orgId][user.userId] = member;
    org.updatedAt = now;

    if (input.makeDefaultOrg || !user.defaultOrgId) {
      user.defaultOrgId = org.orgId;
    }

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'MEMBER_INVITED',
      summary: `Super-Admin allocated ${user.handle} (${user.email}) to ${org.name} as ${member.role}`,
    });
    this.saveState();
    return { org, member };
  }

  /**
   * Deallocates (removes) a user from an organization via Super-Admin control plane.
   * Unlike customer-facing `removeMember`, Super-Admin CAN remove the current OWNER:
   * if other members remain, the highest-ranking remaining member becomes OWNER;
   * if zero members remain, `org.ownerId` transitions to `'unassigned'`.
   */
  public deallocateUserFromOrgByAdmin(input: {
    orgId: string;
    userIdOrEmail: string;
  }): { org: SaaSOrganization; removedUserId: string } {
    const org = this.findOrganization(input.orgId);
    if (!org) {
      throw new Error(`Organization "${input.orgId}" not found.`);
    }
    const user = this.findUserByIdentifier(input.userIdOrEmail);
    const targetUserId = user ? user.userId : String(input.userIdOrEmail || '').trim();
    const orgMembers = this.state.memberships[org.orgId] || {};
    const existing = orgMembers[targetUserId];
    if (!existing) {
      throw new Error(`User "${targetUserId}" is not allocated to ${org.name}.`);
    }

    delete orgMembers[targetUserId];

    // Reconcile org.ownerId if the removed user was the owner
    if (org.ownerId === targetUserId) {
      const remaining = Object.values(orgMembers).filter((m) => m.status === 'ACTIVE');
      if (remaining.length > 0) {
        const nextOwner =
          remaining.find((m) => m.role === 'OWNER') ||
          remaining.find((m) => m.role === 'ADMIN') ||
          remaining[0];
        nextOwner.role = 'OWNER';
        org.ownerId = nextOwner.userId;
      } else {
        org.ownerId = 'unassigned';
      }
    }
    org.updatedAt = new Date().toISOString();

    // Reconcile user.defaultOrgId and active sessions if pointing to this org
    if (user && user.defaultOrgId === org.orgId) {
      const nextAllocatedOrg = Object.values(this.state.organizations).find(
        (o) => o.orgId !== org.orgId && Boolean(this.state.memberships[o.orgId]?.[user.userId])
      );
      user.defaultOrgId = nextAllocatedOrg ? nextAllocatedOrg.orgId : '';
    }
    for (const [, sess] of this.sessions.entries()) {
      if (sess.userId === targetUserId && sess.activeOrgId === org.orgId) {
        const nextAllocatedOrg = Object.values(this.state.organizations).find(
          (o) => o.orgId !== org.orgId && Boolean(this.state.memberships[o.orgId]?.[targetUserId])
        );
        if (nextAllocatedOrg) {
          sess.activeOrgId = nextAllocatedOrg.orgId;
        }
      }
    }

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'MEMBER_REMOVED',
      summary: `Super-Admin deallocated ${existing.handle} (${existing.email}) from ${org.name} (new owner: ${org.ownerId})`,
    });
    this.saveState();
    return { org, removedUserId: targetUserId };
  }

  /**
   * Transfers organization ownership to a target user (or back to `'unassigned'` Super-Admin pool),
   * with explicit disposition for the previous owner (`DEMOTE_TO_ADMIN` or `REMOVE_ACCESS`).
   */
  public transferOrgOwnershipByAdmin(input: {
    orgId: string;
    targetUserIdOrEmail: string;
    previousOwnerDisposition?: 'DEMOTE_TO_ADMIN' | 'REMOVE_ACCESS';
  }): SaaSOrganization {
    const org = this.findOrganization(input.orgId);
    if (!org) {
      throw new Error(`Organization "${input.orgId}" not found.`);
    }
    if (!this.state.memberships[org.orgId]) {
      this.state.memberships[org.orgId] = {};
    }

    const disposition = input.previousOwnerDisposition || 'DEMOTE_TO_ADMIN';
    const rawTarget = String(input.targetUserIdOrEmail || '').trim();
    const now = new Date().toISOString();
    const prevOwnerId = org.ownerId;

    if (!rawTarget || rawTarget.toLowerCase() === 'unassigned') {
      // Return org to Super-Admin unassigned holding pool
      if (prevOwnerId && prevOwnerId !== 'unassigned') {
        if (disposition === 'REMOVE_ACCESS') {
          delete this.state.memberships[org.orgId][prevOwnerId];
        } else if (this.state.memberships[org.orgId][prevOwnerId]) {
          this.state.memberships[org.orgId][prevOwnerId].role = 'ADMIN';
        }
      }
      org.ownerId = 'unassigned';
      org.updatedAt = now;
      this.recordAudit({
        orgId: org.orgId,
        actorUserId: 'superadmin',
        actorEmail: 'superadmin@control-plane.local',
        action: 'MEMBER_ROLE_UPDATED',
        summary: `Super-Admin returned organization ${org.name} ownership to unassigned pool`,
      });
      this.saveState();
      return org;
    }

    const targetUser = this.findUserByIdentifier(rawTarget);
    if (!targetUser) {
      throw new Error(`Target owner user "${rawTarget}" not found.`);
    }

    if (prevOwnerId && prevOwnerId !== 'unassigned' && prevOwnerId !== targetUser.userId) {
      if (disposition === 'REMOVE_ACCESS') {
        delete this.state.memberships[org.orgId][prevOwnerId];
        const prevUser = this.state.users[prevOwnerId];
        if (prevUser && prevUser.defaultOrgId === org.orgId) {
          const nextOrg = Object.values(this.state.organizations).find(
            (o) => o.orgId !== org.orgId && Boolean(this.state.memberships[o.orgId]?.[prevOwnerId])
          );
          prevUser.defaultOrgId = nextOrg ? nextOrg.orgId : '';
        }
      } else if (this.state.memberships[org.orgId][prevOwnerId]) {
        this.state.memberships[org.orgId][prevOwnerId].role = 'ADMIN';
      }
    }

    this.state.memberships[org.orgId][targetUser.userId] = {
      userId: targetUser.userId,
      handle: targetUser.handle,
      email: targetUser.email,
      displayName: targetUser.displayName,
      role: 'OWNER',
      joinedAt: this.state.memberships[org.orgId][targetUser.userId]?.joinedAt || now,
      invitedBy: 'superadmin',
      status: 'ACTIVE',
    };
    org.ownerId = targetUser.userId;
    org.updatedAt = now;

    this.recordAudit({
      orgId: org.orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'MEMBER_ROLE_UPDATED',
      summary: `Super-Admin transferred ownership of ${org.name} from ${prevOwnerId} to ${targetUser.handle} (${targetUser.email}) [previous owner: ${disposition}]`,
    });
    this.saveState();
    return org;
  }

  /**
   * Clones an existing organization's configuration (plan tier, scoped properties, SSO domain)
   * into a new organization with explicit user allocation mode:
   * - `'UNASSIGNED'` (Default): 0 users assigned (`ownerId: 'unassigned'`, `memberships: {}`)
   * - `'SAME_MEMBERS'`: copies the source org's owner and members
   * - `'SPECIFIC_USER'`: allocates only `targetOwnerUserId` as `OWNER`
   */
  public cloneOrganizationByAdmin(input: {
    sourceOrgId: string;
    newName?: string;
    newPlanTier?: SaaSPlanTier;
    allocationMode?: 'UNASSIGNED' | 'SAME_MEMBERS' | 'SPECIFIC_USER';
    targetOwnerUserId?: string | null;
  }): SaaSOrganization {
    const sourceOrg = this.findOrganization(input.sourceOrgId);
    if (!sourceOrg) {
      throw new Error(`Source organization "${input.sourceOrgId}" not found.`);
    }

    const cleanName =
      String(input.newName || '').trim() || `${sourceOrg.name} (Clone)`;
    const slug = slugifyOrgName(cleanName);
    const newOrgId = `org-${slug}-${randomHex(2)}`;
    const now = new Date().toISOString();
    const tier: SaaSPlanTier = input.newPlanTier || sourceOrg.planTier;
    const maxProps = PLAN_QUOTAS[tier].maxProperties;
    const clonedProps = [...sourceOrg.propertyIds].slice(0, maxProps);
    const mode = input.allocationMode || 'UNASSIGNED';

    let ownerId = 'unassigned';
    const clonedMemberships: Record<string, SaaSOrgMember> = {};

    if (mode === 'SAME_MEMBERS') {
      ownerId = sourceOrg.ownerId;
      const srcMembers = this.state.memberships[sourceOrg.orgId] || {};
      for (const [uid, m] of Object.entries(srcMembers)) {
        clonedMemberships[uid] = {
          ...m,
          joinedAt: now,
          invitedBy: 'superadmin-clone',
        };
      }
    } else if (mode === 'SPECIFIC_USER' && input.targetOwnerUserId) {
      const targetUser = this.findUserByIdentifier(input.targetOwnerUserId);
      if (!targetUser) {
        throw new Error(`Target owner user "${input.targetOwnerUserId}" not found.`);
      }
      ownerId = targetUser.userId;
      clonedMemberships[targetUser.userId] = {
        userId: targetUser.userId,
        handle: targetUser.handle,
        email: targetUser.email,
        displayName: targetUser.displayName,
        role: 'OWNER',
        joinedAt: now,
        invitedBy: 'superadmin-clone',
        status: 'ACTIVE',
      };
    }

    const clonedOrg: SaaSOrganization = {
      orgId: newOrgId,
      slug,
      name: cleanName,
      planTier: tier,
      ownerId,
      ssoDomain: sourceOrg.ssoDomain,
      ssoEnforced: sourceOrg.ssoEnforced,
      propertyIds: clonedProps,
      quotas: {
        ...PLAN_QUOTAS[tier],
        runsUsedToday: 0,
        aiEvaluationsUsedMonth: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.state.organizations[newOrgId] = clonedOrg;
    this.state.memberships[newOrgId] = clonedMemberships;
    this.state.apiKeys[newOrgId] = [];

    this.recordAudit({
      orgId: newOrgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'ORG_CREATED',
      summary: `Super-Admin cloned organization "${sourceOrg.name}" -> "${cleanName}" (${tier} · allocation=${mode} · owner=${ownerId})`,
    });
    this.saveState();
    return clonedOrg;
  }

  public listAllAuditLogs(limit = 100): SaaSAuditEvent[] {
    return this.state.auditLogs.slice(0, limit);
  }

  public getActiveSessionsCount(): number {
    return this.sessions.size;
  }

  /**
   * Provisions a new SaaS user account from the Super-Admin Control Plane,
   * optionally allocating them to an existing organization (or leaving them unallocated).
   */
  public createSaaSUserByAdmin(input: {
    handle?: string;
    email: string;
    displayName?: string;
    jobTitle?: string;
    password?: string;
    allocateOrgId?: string;
    allocateRole?: SaaSOrgRole;
  }): PublicSaaSUser {
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('A valid email address is required to provision a user.');
    }
    const existingByEmail = this.findUserByIdentifier(cleanEmail);
    if (existingByEmail) {
      throw new Error(`A user with email "${cleanEmail}" already exists (${existingByEmail.handle}).`);
    }

    const emailPrefix = cleanEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '-') || 'engineer';
    const rawHandle = String(input.handle || '').trim().toLowerCase() || `${emailPrefix}-${randomHex(2)}`;
    const existingByHandle = this.findUserByIdentifier(rawHandle);
    const finalHandle = existingByHandle ? `${rawHandle}-${randomHex(2)}` : rawHandle;
    const userId = `usr-${slugifyOrgName(finalHandle).slice(0, 18)}-${randomHex(2)}`;
    const now = new Date().toISOString();
    const rawPassword =
      typeof input.password === 'string' && input.password.trim().length >= 8
        ? input.password.trim()
        : `Enterprise#${randomHex(6)}9A!`;
    const hashed = hashUserPassword(rawPassword);

    const newUser: SaaSUserRecord = {
      userId,
      handle: finalHandle,
      email: cleanEmail,
      displayName:
        String(input.displayName || '').trim() ||
        emailPrefix
          .split(/[._-]+/)
          .filter(Boolean)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ') ||
        finalHandle,
      jobTitle: String(input.jobTitle || '').trim() || 'Edge Release Engineer',
      authProvider: 'credentials',
      status: 'ACTIVE',
      defaultOrgId: '',
      createdAt: now,
      lastLoginAt: null,
      loginCount: 0,
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
    };

    this.state.users[userId] = newUser;

    if (input.allocateOrgId && input.allocateOrgId !== 'unassigned') {
      const targetOrg = this.findOrganization(input.allocateOrgId);
      if (targetOrg) {
        this.allocateUserToOrgByAdmin({
          orgId: targetOrg.orgId,
          userIdOrEmail: userId,
          role: input.allocateRole || 'RELEASE_ENGINEER',
          makeDefaultOrg: true,
        });
      }
    }

    this.recordAudit({
      orgId: newUser.defaultOrgId || 'control-plane',
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'USER_REGISTERED',
      summary: `Super-Admin provisioned user ${newUser.handle} (${newUser.email})${
        newUser.defaultOrgId ? ` and allocated to ${newUser.defaultOrgId}` : ' (no initial org allocation)'
      }`,
    });
    this.saveState();
    return toPublicUser(newUser);
  }

  public updateSaaSUserStatusByAdmin(
    userIdOrEmail: string,
    status: 'ACTIVE' | 'SUSPENDED'
  ): PublicSaaSUser | null {
    const user = this.findUserByIdentifier(userIdOrEmail);
    if (!user) return null;
    user.status = status;
    if (status === 'SUSPENDED') {
      this.revokeUserSessionsByAdmin(user.userId);
    }
    this.recordAudit({
      orgId: user.defaultOrgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'MEMBER_ROLE_UPDATED',
      summary: `Super-Admin set user ${user.handle} (${user.email}) status to ${status}`,
    });
    this.saveState();
    return toPublicUser(user);
  }

  public resetSaaSUserPasswordByAdmin(
    userIdOrEmail: string,
    newPassword: string
  ): PublicSaaSUser | null {
    const user = this.findUserByIdentifier(userIdOrEmail);
    if (!user) return null;
    const hashed = hashUserPassword(newPassword);
    user.passwordHash = hashed.hash;
    user.passwordSalt = hashed.salt;
    this.revokeUserSessionsByAdmin(user.userId);
    this.recordAudit({
      orgId: user.defaultOrgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'MEMBER_ROLE_UPDATED',
      summary: `Super-Admin reset password and rotated sessions for ${user.handle} (${user.email})`,
    });
    this.saveState();
    return toPublicUser(user);
  }

  public revokeUserSessionsByAdmin(userIdOrEmail: string): number {
    const user = this.findUserByIdentifier(userIdOrEmail);
    const targetId = user ? user.userId : userIdOrEmail;
    let revoked = 0;
    for (const [token, sess] of this.sessions.entries()) {
      if (sess.userId === targetId) {
        this.sessions.delete(token);
        revoked++;
      }
    }
    return revoked;
  }

  public updateOrgPlanTierByAdmin(
    orgId: string,
    planTier: SaaSPlanTier
  ): SaaSOrganization | null {
    const org = this.findOrganization(orgId);
    if (!org) return null;
    org.planTier = planTier;
    const tierQuotas: Record<
      SaaSPlanTier,
      { maxProperties: number; maxDailyRuns: number; maxMonthlyAiEvaluations: number }
    > = {
      FREE: { maxProperties: 2, maxDailyRuns: 15, maxMonthlyAiEvaluations: 30 },
      PRO: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300 },
      ENTERPRISE: { maxProperties: 15, maxDailyRuns: 500, maxMonthlyAiEvaluations: 1500 },
    };
    org.quotas = {
      ...org.quotas,
      ...tierQuotas[planTier],
    };
    org.updatedAt = new Date().toISOString();
    this.recordAudit({
      orgId: org.orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'ORG_PROPERTIES_UPDATED',
      summary: `Super-Admin updated organization ${org.name} plan tier to ${planTier}`,
    });
    this.saveState();
    return org;
  }

  public resetOrgQuotasByAdmin(orgId: string): SaaSOrganization | null {
    const org = this.findOrganization(orgId);
    if (!org) return null;
    org.quotas.runsUsedToday = 0;
    org.quotas.aiEvaluationsUsedMonth = 0;
    org.updatedAt = new Date().toISOString();
    this.recordAudit({
      orgId: org.orgId,
      actorUserId: 'superadmin',
      actorEmail: 'superadmin@control-plane.local',
      action: 'ORG_PROPERTIES_UPDATED',
      summary: `Super-Admin reset daily synthetic run and monthly VLM counters for ${org.name}`,
    });
    this.saveState();
    return org;
  }

  public deleteOrganizationByAdmin(orgId: string): boolean {
    const org = this.findOrganization(orgId);
    if (!org || org.orgId === 'org-global-edge') return false;
    const deletedId = org.orgId;
    delete this.state.organizations[deletedId];
    delete this.state.memberships[deletedId];
    delete this.state.apiKeys[deletedId];

    // Reconcile any user whose defaultOrgId or active session pointed to the deleted org
    for (const user of Object.values(this.state.users)) {
      if (user.defaultOrgId === deletedId) {
        const nextOrg = Object.values(this.state.organizations).find(
          (o) => Boolean(this.state.memberships[o.orgId]?.[user.userId])
        );
        user.defaultOrgId = nextOrg ? nextOrg.orgId : '';
      }
    }
    for (const [, sess] of this.sessions.entries()) {
      if (sess.activeOrgId === deletedId) {
        const nextOrg = Object.values(this.state.organizations).find(
          (o) => Boolean(this.state.memberships[o.orgId]?.[sess.userId])
        );
        if (nextOrg) {
          sess.activeOrgId = nextOrg.orgId;
        }
      }
    }

    this.saveState();
    return true;
  }

  public factoryResetAllTenantsByAdmin(): {
    organizationsCount: number;
    usersCount: number;
  } {
    this.state = this.buildSeedState();
    this.sessions.clear();
    this.saveState();
    return {
      organizationsCount: Object.keys(this.state.organizations).length,
      usersCount: Object.keys(this.state.users).length,
    };
  }

  /**
   * High-speed single-commit batch seeder for scale verification (provisions up to 2,500 orgs
   * and 25,000 users in memory with 1 disk flush).
   */
  public seedBulkTenantsByAdmin(input: {
    orgCount: number;
    userCount: number;
  }): {
    addedOrgsCount: number;
    addedUsersCount: number;
    totalOrganizationsCount: number;
    totalUsersCount: number;
  } {
    const orgCount = Math.max(0, Math.min(2500, Math.floor(Number(input.orgCount) || 0)));
    const userCount = Math.max(0, Math.min(25000, Math.floor(Number(input.userCount) || 0)));
    const nowIso = new Date().toISOString();
    const tiers: SaaSPlanTier[] = ['FREE', 'PRO', 'ENTERPRISE'];
    const tierQuotas: Record<
      SaaSPlanTier,
      { maxProperties: number; maxDailyRuns: number; maxMonthlyAiEvaluations: number }
    > = {
      FREE: { maxProperties: 2, maxDailyRuns: 15, maxMonthlyAiEvaluations: 30 },
      PRO: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300 },
      ENTERPRISE: { maxProperties: 15, maxDailyRuns: 500, maxMonthlyAiEvaluations: 1500 },
    };

    const sharedHashed = hashUserPassword('ReleaseGate!2026');
    const createdOrgIds: string[] = [];

    for (let i = 1; i <= orgCount; i++) {
      const orgId = `org-scale-${String(i).padStart(4, '0')}`;
      if (this.state.organizations[orgId]) continue;
      const tier = tiers[i % 3];
      const q = tierQuotas[tier];
      const runsUsed = i % 9 === 0 ? q.maxDailyRuns : (i * 7) % q.maxDailyRuns;
      this.state.organizations[orgId] = {
        orgId,
        slug: `fleet-tenant-${String(i).padStart(4, '0')}`,
        name: `Enterprise Cloud Fleet #${String(i).padStart(4, '0')}`,
        planTier: tier,
        ownerId: 'unassigned',
        ssoEnforced: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        propertyIds: ['www', 'trailhead'],
        quotas: {
          ...q,
          runsUsedToday: runsUsed,
          aiEvaluationsUsedMonth: (i * 11) % q.maxMonthlyAiEvaluations,
        },
      };
      this.state.memberships[orgId] = {};
      this.state.apiKeys[orgId] = [];
      createdOrgIds.push(orgId);
    }

    let addedUsersCount = 0;
    for (let j = 1; j <= userCount; j++) {
      const userId = `usr-scale-${String(j).padStart(5, '0')}`;
      if (this.state.users[userId]) continue;
      const handle = `sre-scale-${String(j).padStart(5, '0')}`;
      const email = `sre.scale.${j}@enterprise-fleet.io`;
      const isAllocated = createdOrgIds.length > 0 && j % 5 !== 0;
      const targetOrgId = isAllocated
        ? createdOrgIds[(j - 1) % createdOrgIds.length]
        : '';

      this.state.users[userId] = {
        userId,
        handle,
        email,
        displayName: `Scale SRE Operator #${String(j).padStart(5, '0')}`,
        jobTitle: j % 2 === 0 ? 'Principal Release Engineer' : 'Staff Edge Reliability Lead',
        authProvider: j % 3 === 0 ? 'SSO' : j % 2 === 0 ? 'GOOGLE' : 'LOCAL',
        passwordHash: sharedHashed.hash,
        passwordSalt: sharedHashed.salt,
        defaultOrgId: targetOrgId,
        createdAt: nowIso,
        lastLoginAt: null,
        loginCount: 0,
        status: j % 14 === 0 ? 'SUSPENDED' : 'ACTIVE',
      };
      addedUsersCount++;

      if (targetOrgId && this.state.organizations[targetOrgId]) {
        const org = this.state.organizations[targetOrgId];
        if (!this.state.memberships[targetOrgId]) {
          this.state.memberships[targetOrgId] = {};
        }
        const existingMembersCount = Object.keys(this.state.memberships[targetOrgId]).length;
        const role: SaaSOrgRole = existingMembersCount === 0 ? 'OWNER' : 'RELEASE_ENGINEER';
        if (existingMembersCount === 0 || org.ownerId === 'unassigned') {
          org.ownerId = userId;
        }
        this.state.memberships[targetOrgId][userId] = {
          userId,
          role,
          joinedAt: nowIso,
          invitedBy: 'superadmin-scale-seeder',
          handle,
          email,
          displayName: `Scale SRE Operator #${String(j).padStart(5, '0')}`,
          status: 'ACTIVE',
        };
      }
    }

    this.saveState();
    return {
      addedOrgsCount: createdOrgIds.length,
      addedUsersCount,
      totalOrganizationsCount: Object.keys(this.state.organizations).length,
      totalUsersCount: Object.keys(this.state.users).length,
    };
  }

  /**
   * Executes batch Super-Admin operations across an arbitrary list of orgIds with a single disk commit.
   */
  public bulkOperateOrganizationsByAdmin(input: {
    orgIds: string[];
    action: 'RESET_QUOTAS' | 'SET_PLAN' | 'ALLOCATE_USER' | 'UNASSIGN_ALL';
    planTier?: SaaSPlanTier;
    targetUserIdOrEmail?: string;
    role?: SaaSOrgRole;
  }): { updatedCount: number; affectedOrgIds: string[] } {
    const affectedOrgIds: string[] = [];
    const tierQuotas: Record<
      SaaSPlanTier,
      { maxProperties: number; maxDailyRuns: number; maxMonthlyAiEvaluations: number }
    > = {
      FREE: { maxProperties: 2, maxDailyRuns: 15, maxMonthlyAiEvaluations: 30 },
      PRO: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300 },
      ENTERPRISE: { maxProperties: 15, maxDailyRuns: 500, maxMonthlyAiEvaluations: 1500 },
    };

    const targetUser =
      input.action === 'ALLOCATE_USER' && input.targetUserIdOrEmail
        ? this.findUserByIdentifier(input.targetUserIdOrEmail)
        : null;

    for (const rawId of input.orgIds) {
      const org = this.findOrganization(rawId);
      if (!org) continue;

      if (input.action === 'RESET_QUOTAS') {
        org.quotas.runsUsedToday = 0;
        org.quotas.aiEvaluationsUsedMonth = 0;
        org.updatedAt = new Date().toISOString();
        affectedOrgIds.push(org.orgId);
      } else if (input.action === 'SET_PLAN' && input.planTier) {
        org.planTier = input.planTier;
        org.quotas = {
          ...org.quotas,
          ...tierQuotas[input.planTier],
        };
        org.updatedAt = new Date().toISOString();
        affectedOrgIds.push(org.orgId);
      } else if (input.action === 'ALLOCATE_USER' && targetUser) {
        if (!this.state.memberships[org.orgId]) {
          this.state.memberships[org.orgId] = {};
        }
        const wasUnassigned =
          !org.ownerId ||
          org.ownerId === 'unassigned' ||
          Object.keys(this.state.memberships[org.orgId]).length === 0;
        const effectiveRole: SaaSOrgRole = wasUnassigned
          ? 'OWNER'
          : input.role || 'RELEASE_ENGINEER';
        this.state.memberships[org.orgId][targetUser.userId] = {
          userId: targetUser.userId,
          orgId: org.orgId,
          role: effectiveRole,
          joinedAt: new Date().toISOString(),
          invitedBy: 'superadmin-bulk',
        };
        if (wasUnassigned || effectiveRole === 'OWNER') {
          org.ownerId = targetUser.userId;
        }
        if (!targetUser.defaultOrgId || targetUser.defaultOrgId === 'unassigned') {
          targetUser.defaultOrgId = org.orgId;
        }
        org.updatedAt = new Date().toISOString();
        affectedOrgIds.push(org.orgId);
      } else if (input.action === 'UNASSIGN_ALL' && org.orgId !== 'org-global-edge') {
        this.state.memberships[org.orgId] = {};
        org.ownerId = 'unassigned';
        org.updatedAt = new Date().toISOString();
        affectedOrgIds.push(org.orgId);
      }
    }

    if (affectedOrgIds.length > 0) {
      this.saveState();
    }
    return {
      updatedCount: affectedOrgIds.length,
      affectedOrgIds,
    };
  }

  /**
   * Executes batch Super-Admin operations across an arbitrary list of userIds with a single disk commit.
   */
  public bulkOperateUsersByAdmin(input: {
    userIds: string[];
    action: 'SUSPEND' | 'ACTIVATE' | 'REVOKE_SESSIONS' | 'ALLOCATE_ORG';
    targetOrgId?: string;
    role?: SaaSOrgRole;
  }): { updatedCount: number; affectedUserIds: string[] } {
    const affectedUserIds: string[] = [];
    const targetOrg =
      input.action === 'ALLOCATE_ORG' && input.targetOrgId
        ? this.findOrganization(input.targetOrgId)
        : null;

    for (const rawUserId of input.userIds) {
      const user = this.findUserByIdentifier(rawUserId);
      if (!user) continue;

      if (input.action === 'SUSPEND' && user.userId !== 'usr-01-principal') {
        user.status = 'SUSPENDED';
        this.revokeUserSessionsByAdmin(user.userId);
        affectedUserIds.push(user.userId);
      } else if (input.action === 'ACTIVATE') {
        user.status = 'ACTIVE';
        affectedUserIds.push(user.userId);
      } else if (input.action === 'REVOKE_SESSIONS') {
        this.revokeUserSessionsByAdmin(user.userId);
        affectedUserIds.push(user.userId);
      } else if (input.action === 'ALLOCATE_ORG' && targetOrg) {
        if (!this.state.memberships[targetOrg.orgId]) {
          this.state.memberships[targetOrg.orgId] = {};
        }
        const wasUnassigned =
          !targetOrg.ownerId ||
          targetOrg.ownerId === 'unassigned' ||
          Object.keys(this.state.memberships[targetOrg.orgId]).length === 0;
        const effectiveRole: SaaSOrgRole = wasUnassigned
          ? 'OWNER'
          : input.role || 'RELEASE_ENGINEER';
        this.state.memberships[targetOrg.orgId][user.userId] = {
          userId: user.userId,
          orgId: targetOrg.orgId,
          role: effectiveRole,
          joinedAt: new Date().toISOString(),
          invitedBy: 'superadmin-bulk',
        };
        if (wasUnassigned) {
          targetOrg.ownerId = user.userId;
        }
        if (!user.defaultOrgId || user.defaultOrgId === 'unassigned') {
          user.defaultOrgId = targetOrg.orgId;
        }
        affectedUserIds.push(user.userId);
      }
    }

    if (affectedUserIds.length > 0) {
      this.saveState();
    }
    return {
      updatedCount: affectedUserIds.length,
      affectedUserIds,
    };
  }
}

export const defaultSaaSTenantManager = new SaaSTenantManager();

