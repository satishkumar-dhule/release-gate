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
      const randomPass = hashUserPassword(randomHex(16));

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
}

export const defaultSaaSTenantManager = new SaaSTenantManager();
