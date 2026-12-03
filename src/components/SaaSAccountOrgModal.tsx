import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Copy,
  Eye,
  GitCompareArrows,
  Globe,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import heroSculptureImg from '../assets/images/studio_horizon_wave_1796093793635.jpg';
import {
  GLOBAL_EXECUTION_POPS,
  resolveExecutionPopOption,
} from '../config/template.config';
import {
  type RegistrationFieldKey,
  type SaaSOrgRole,
  type SaaSPlanTier,
  type SaaSSessionContext,
  evaluatePasswordStrength,
  slugifyOrgName,
  validateSaaSLoginInput,
  validateSaaSRegistrationInput,
} from '../engine/saasTenantEngine';
import type { AppConfig } from '../engine/types';
import {
  auth,
  firebaseSignOut,
  googleProvider,
  isFirebaseConfigured,
  signInWithPopup,
  syncFirebaseUserAndOrg,
} from '../firebase';
import {
  type ConsumptionBankStatement,
  type WorkspaceConsumptionReport,
} from '../engine/consumptionTrackerEngine';
import { SaaSUsageConsumptionView } from './SaaSUsageConsumptionView';

export type SaaSConsoleTab = 'orgs' | 'members' | 'apikeys' | 'capacity' | 'audit';

export interface OrgLedgerSnapshot {
  orgId: string;
  planTier: SaaSPlanTier;
  limits: {
    maxProperties: number;
    maxDailyRuns: number;
    maxMonthlyAiEvaluations: number;
    maxApiKeys: number;
    maxMembers: number;
    maxWaivers: number;
    maxSuitesChecksPerProperty: number;
  };
  usage: {
    propertiesCount: number;
    runsUsedToday: number;
    aiEvaluationsUsedMonth: number;
    apiKeysCount: number;
    membersCount: number;
    waiversCount: number;
    usageDayBucket: string;
    usageMonthBucket: string;
  };
  userSummaries: Array<{
    userId: string;
    userEmail: string;
    totalActionsAllowed: number;
    totalActionsBlocked: number;
    runsTriggered: number;
    aiEvaluationsTriggered: number;
    propertiesMutated: number;
    waiversMutated: number;
    suitesMutated: number;
    lastActiveAt: string;
    lastAction: string;
    isRateLimited: boolean;
    rateLimitedReason?: string;
  }>;
  ledgerIntegrity: {
    valid: boolean;
    entriesChecked: number;
  };
  activityLedger: Array<{
    id: string;
    seq: number;
    at: string;
    orgId: string;
    userId: string;
    userEmail: string;
    category: string;
    action: string;
    target: string;
    outcome: 'ALLOWED' | 'BLOCKED_CAPACITY';
    quotaSnapshot: {
      used: number;
      limit: number;
      utilizationPercent: number;
    };
    prevHash: string;
    entryHash: string;
  }>;
  statement?: ConsumptionBankStatement;
  report?: WorkspaceConsumptionReport;
}

export interface DemoPersonaSummary {
  userId: string;
  handle: string;
  email: string;
  displayName: string;
  jobTitle: string;
  defaultOrgId: string;
  role: SaaSOrgRole;
}

export interface SaaSAccountOrgModalProps {
  open: boolean;
  onClose: () => void;
  context: SaaSSessionContext;
  sessionToken: string | null;
  demoPersonas?: DemoPersonaSummary[];
  allProperties: AppConfig[];
  scopeWorkspaceToOrg: boolean;
  onToggleScopeWorkspaceToOrg: (enabled: boolean) => void;
  onContextUpdated: (nextContext: SaaSSessionContext, nextToken?: string | null) => void;
  onSignOutToLoginGate: () => void;
  initialTab?: SaaSConsoleTab;
}

function roleBadgeStyle(role: SaaSOrgRole): string {
  switch (role) {
    case 'OWNER':
      return 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300';
    case 'ADMIN':
      return 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
    case 'RELEASE_ENGINEER':
      return 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300';
    case 'VIEWER':
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

function tierBadgeStyle(tier: SaaSPlanTier): string {
  switch (tier) {
    case 'ENTERPRISE':
      return 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300';
    case 'PRO':
      return 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
    case 'FREE':
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export const SaaSAccountOrgModal: React.FC<SaaSAccountOrgModalProps> = ({
  open,
  onClose,
  context,
  sessionToken,
  allProperties,
  scopeWorkspaceToOrg,
  onToggleScopeWorkspaceToOrg,
  onContextUpdated,
  onSignOutToLoginGate,
  initialTab = 'orgs',
}) => {
  const [activeTab, setActiveTab] = useState<SaaSConsoleTab>(initialTab);
  const [authSubMode, setAuthSubMode] = useState<'none' | 'login' | 'register'>('none');

  // Login by User ID or Email state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginFieldErrors, setLoginFieldErrors] = useState<
    Partial<Record<'identifier' | 'password', string>>
  >({});
  const [authBusy, setAuthBusy] = useState(false);

  // Register new User ID + Email + Organization state with live validation
  const [regUserId, setRegUserId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regOrgName, setRegOrgName] = useState('');
  const [regPlanTier, setRegPlanTier] = useState<SaaSPlanTier>('PRO');
  const [regTouched, setRegTouched] = useState<Partial<Record<RegistrationFieldKey, boolean>>>({});
  const [regServerErrors, setRegServerErrors] = useState<
    Partial<Record<RegistrationFieldKey, string>>
  >({});

  // Create Organization state
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [newOrgTier, setNewOrgTier] = useState<SaaSPlanTier>('ENTERPRISE');
  const [creatingOrg, setCreatingOrg] = useState(false);

  // Invite Team Member by User ID or Email state
  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [inviteDisplayName, setInviteDisplayName] = useState('');
  const [inviteRole, setInviteRole] = useState<SaaSOrgRole>('RELEASE_ENGINEER');
  const [invitingMember, setInvitingMember] = useState(false);

  // Org API Key state
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newlyCreatedSecretKey, setNewlyCreatedSecretKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);

  // Org Capacity & Activity Ledger state
  const [orgLedger, setOrgLedger] = useState<OrgLedgerSnapshot | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [modalExpanded, setModalExpanded] = useState(false);

  const refreshOrgLedger = async (targetOrgId = context.activeOrg.orgId) => {
    setLedgerLoading(true);
    try {
      const resp = await fetch(`/api/v1/saas/orgs/${encodeURIComponent(targetOrgId)}/ledger`, {
        headers: {
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.ok) {
          setOrgLedger(data);
        }
      }
    } catch {
      // ignore transient fetch errors
    } finally {
      setLedgerLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (open && context.activeOrg.orgId) {
      refreshOrgLedger(context.activeOrg.orgId);
    }
  }, [open, context.activeOrg.orgId, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const liveRegValidation = useMemo(
    () =>
      validateSaaSRegistrationInput({
        userId: regUserId,
        email: regEmail,
        displayName: regName,
        orgName: regOrgName,
        password: regPassword,
        confirmPassword: regConfirmPassword,
      }),
    [regUserId, regEmail, regName, regOrgName, regPassword, regConfirmPassword]
  );

  if (!open) return null;

  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSaaSLoginInput({
      identifier: loginIdentifier,
      password: loginPassword,
    });
    if (!check.valid) {
      setLoginFieldErrors(check.fieldErrors);
      toast.error(check.firstError || 'Please enter a valid User ID / Email and Password.');
      return;
    }
    setLoginFieldErrors({});
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/login', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
          preferredOrgId: context.activeOrg.orgId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        if (data.fieldErrors) setLoginFieldErrors(data.fieldErrors);
        toast.error(data.error || 'Authentication failed');
        return;
      }
      onContextUpdated(data.context, data.sessionToken || sessionToken);
      setAuthSubMode('none');
      setLoginPassword('');
      toast.success(
        `Signed in as ${data.context.user.displayName} (${data.context.user.userId})`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Login request failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegTouched({
      userId: true,
      email: true,
      displayName: true,
      orgName: true,
      password: true,
      confirmPassword: true,
    });
    if (!liveRegValidation.valid) {
      toast.error(
        liveRegValidation.firstError || 'Please resolve the highlighted validation errors.'
      );
      return;
    }
    setRegServerErrors({});
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/register', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          userId: regUserId.trim(),
          email: regEmail.trim(),
          displayName: regName.trim(),
          password: regPassword,
          confirmPassword: regConfirmPassword,
          orgName: regOrgName.trim(),
          planTier: regPlanTier,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        if (data.fieldErrors) setRegServerErrors(data.fieldErrors);
        toast.error(data.error || 'Registration failed');
        return;
      }
      onContextUpdated(data.context, data.sessionToken || sessionToken);
      setAuthSubMode('none');
      setRegPassword('');
      setRegConfirmPassword('');
      toast.success(
        `Created account ${data.context.user.userId} & organization ${data.context.activeOrg.name}`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Registration request failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!auth || !isFirebaseConfigured()) {
      toast.info(
        'Configure VITE_FIREBASE_API_KEY in environment variables to enable live Google OAuth popup, or use User ID / Email login.'
      );
      return;
    }
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const fbUser = cred.user;
      await syncFirebaseUserAndOrg({
        user: fbUser,
        orgId: context.activeOrg.orgId,
        orgSlug: context.activeOrg.slug,
        orgName: context.activeOrg.name,
        plan: context.activeOrg.planTier,
        region: 'us-east-1',
      });
      const resp = await fetch('/api/v1/saas/auth/google-sync', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          photoURL: fbUser.photoURL,
        }),
      });
      const data = await resp.json();
      if (data.authenticated && data.context) {
        onContextUpdated(data.context, data.sessionToken || sessionToken);
        setAuthSubMode('none');
        toast.success(`Authenticated with Google Cloud & Firestore (${fbUser.email})`);
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Google Sign-In popup was closed or blocked in preview iframe'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSwitchOrg = async (orgId: string) => {
    if (orgId === context.activeOrg.orgId) return;
    try {
      const resp = await fetch(`/api/v1/saas/orgs/${encodeURIComponent(orgId)}/switch`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ actorUserId: context.user.userId }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.context) {
        toast.error(data.error || 'Failed to switch organization');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      toast.success(
        `Switched active organization to ${data.context.activeOrg.name} (${data.context.activeOrg.planTier})`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to switch organization');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newOrgName.trim().length < 3) {
      toast.error('Organization name must be at least 3 characters');
      return;
    }
    setCreatingOrg(true);
    try {
      const resp = await fetch('/api/v1/saas/orgs', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          actorUserId: context.user.userId,
          name: newOrgName.trim(),
          slug: newOrgSlug.trim() || undefined,
          planTier: newOrgTier,
          propertyIds: allProperties.slice(0, 4).map((p) => p.id),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.created || !data.context) {
        toast.error(data.error || 'Failed to create organization');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      setNewOrgName('');
      setNewOrgSlug('');
      toast.success(`Created organization ${data.organization.name}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Organization creation failed');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleToggleOrgProperty = async (propId: string) => {
    const current = context.activeOrg.propertyIds;
    const exists = current.includes(propId);
    const nextIds = exists
      ? current.filter((id) => id !== propId)
      : [...current, propId];
    if (nextIds.length === 0) {
      toast.error('An organization must retain at least 1 monitored property');
      return;
    }
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(context.activeOrg.orgId)}/properties`,
        {
          method: 'PUT',
          headers: authHeaders,
          body: JSON.stringify({
            actorUserId: context.user.userId,
            propertyIds: nextIds,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.context) {
        toast.error(data.error || 'Failed to update organization property scope');
        return;
      }
      onContextUpdated(data.context, sessionToken);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Property assignment failed');
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteIdentifier.trim()) {
      toast.error('Enter a User ID / Handle or Email to invite');
      return;
    }
    setInvitingMember(true);
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(context.activeOrg.orgId)}/members`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            actorUserId: context.user.userId,
            identifierOrEmail: inviteIdentifier.trim(),
            displayName: inviteDisplayName.trim() || undefined,
            role: inviteRole,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.added || !data.context) {
        toast.error(data.error || 'Failed to invite member');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      setInviteIdentifier('');
      setInviteDisplayName('');
      toast.success(
        `Added ${data.member.userId} (${data.member.email}) as ${data.member.role}`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to invite member');
    } finally {
      setInvitingMember(false);
    }
  };

  const handleUpdateMemberRole = async (targetUserId: string, nextRole: SaaSOrgRole) => {
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(
          context.activeOrg.orgId
        )}/members/${encodeURIComponent(targetUserId)}`,
        {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({
            actorUserId: context.user.userId,
            role: nextRole,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.context) {
        toast.error(data.error || 'Failed to update role');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      toast.success(`Updated ${targetUserId} to ${nextRole}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update role');
    }
  };

  const handleRemoveMember = async (targetUserId: string) => {
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(
          context.activeOrg.orgId
        )}/members/${encodeURIComponent(targetUserId)}?actorUserId=${encodeURIComponent(
          context.user.userId
        )}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.context) {
        toast.error(data.error || 'Failed to remove member');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      toast.success(`Removed ${targetUserId} from ${context.activeOrg.name}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyLabel.trim()) {
      toast.error('Enter a key label (e.g. GitHub Actions Prod Gate)');
      return;
    }
    setCreatingKey(true);
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(context.activeOrg.orgId)}/api-keys`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            actorUserId: context.user.userId,
            label: newKeyLabel.trim(),
            scopes: ['runs:trigger', 'verdicts:read', 'policies:write', 'mcp:execute'],
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.created || !data.context) {
        toast.error(data.error || 'Failed to create API key');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      setNewKeyLabel('');
      setNewlyCreatedSecretKey(data.rawSecretKey);
      toast.success(`Generated scoped API key for ${context.activeOrg.slug}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'API key creation failed');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    try {
      const resp = await fetch(
        `/api/v1/saas/orgs/${encodeURIComponent(
          context.activeOrg.orgId
        )}/api-keys/${encodeURIComponent(keyId)}?actorUserId=${encodeURIComponent(
          context.user.userId
        )}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.context) {
        toast.error(data.error || 'Failed to revoke API key');
        return;
      }
      onContextUpdated(data.context, sessionToken);
      toast.info(`Revoked API key ${keyId}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke API key');
    }
  };

  const canManageMembers = context.permissions.includes('org:manage_members');
  const canManageKeys = context.permissions.includes('org:manage_api_keys');

  return (
    <div
      data-testid="saas-account-org-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-5 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.985, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
        data-testid="saas-account-org-modal-frame"
        className={`studio-glass flex flex-col overflow-hidden rounded-2xl text-card-foreground transition-all ${
          modalExpanded
            ? 'h-[96vh] max-h-[96vh] w-full max-w-[97vw]'
            : 'h-[90vh] min-h-[560px] max-h-[920px] w-full max-w-6xl'
        }`}
      >
        {/* Unified Row 1 Toolbar matching 1. Sites, 2. Compare, 3. Configure, 4. Automate */}
        <div className="sc-toolbar shrink-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <h2 className="font-display text-sm font-bold tracking-tight text-foreground truncate">
              {context.activeOrg.name}
            </h2>
            <span
              className={`sc-badge ${tierBadgeStyle(
                context.activeOrg.planTier
              )}`}
            >
              {context.activeOrg.planTier}
            </span>
            <span
              className={`sc-badge ${roleBadgeStyle(
                context.activeRole
              )}`}
            >
              {context.activeRole}
            </span>
            <span className="hidden sm:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-muted-foreground" data-testid="saas-active-user-id">
              Signed in as <strong className="font-mono text-foreground">{context.user.userId}</strong>
            </span>
            <span className="hidden md:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">
              ·
            </span>
            <span
              data-testid="saas-active-user-email"
              className="hidden md:inline font-mono text-[11px] text-muted-foreground truncate max-w-[220px]"
            >
              {context.user.email}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="saas-toggle-login-form"
              onClick={() =>
                setAuthSubMode((m) => (m === 'login' ? 'none' : 'login'))
              }
              className={`sc-btn sc-btn-sm ${
                authSubMode === 'login'
                  ? 'sc-btn-primary'
                  : 'sc-btn-secondary'
              }`}
            >
              <LogIn className="h-3 w-3" />
              <span>Switch Account</span>
            </button>

            <button
              type="button"
              data-testid="saas-toggle-register-form"
              onClick={() =>
                setAuthSubMode((m) => (m === 'register' ? 'none' : 'register'))
              }
              className={`sc-btn sc-btn-sm ${
                authSubMode === 'register'
                  ? 'sc-btn-primary'
                  : 'sc-btn-secondary'
              }`}
            >
              <UserPlus className="h-3 w-3" />
              <span>New Account</span>
            </button>

            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              data-testid="saas-google-oauth-btn"
              className="sc-btn sc-btn-sm sc-btn-secondary"
            >
              <ShieldCheck className="h-3 w-3 text-[var(--sc-accent)]" />
              <span>Google Sign-In</span>
            </button>

            <button
              type="button"
              data-testid="saas-signout-to-gate-btn"
              onClick={async () => {
                if (auth) {
                  await firebaseSignOut(auth).catch(() => null);
                }
                onClose();
                onSignOutToLoginGate();
              }}
              title="Return to the Home & Sign-In page"
              className="sc-btn sc-btn-sm sc-btn-secondary text-muted-foreground hover:text-rose-700 dark:hover:text-rose-400"
            >
              <LogOut className="h-3 w-3" />
              <span>Sign Out</span>
            </button>

            <button
              type="button"
              onClick={() => setModalExpanded((v) => !v)}
              aria-label={modalExpanded ? 'Restore modal size' : 'Expand modal to full screen'}
              title={modalExpanded ? 'Compact Window' : 'Expand Full Screen'}
              data-testid="saas-modal-expand-toggle"
              className="sc-btn sc-btn-sm sc-btn-secondary text-muted-foreground hover:text-foreground"
            >
              {modalExpanded ? (
                <>
                  <Minimize2 className="h-3 w-3" />
                  <span className="hidden sm:inline">Compact</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" />
                  <span className="hidden sm:inline">Full Screen</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace settings"
              data-testid="saas-modal-close"
              className="sc-btn sc-btn-icon-sm sc-btn-secondary text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Optional Quick Login or New Account Drawer */}
        {authSubMode !== 'none' && (
          <div className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/60 px-4 py-3">
            {authSubMode === 'login' && (
              <form
                onSubmit={handleLoginSubmit}
                data-testid="saas-inline-login-form"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                    Username or Email
                  </label>
                  <input
                    type="text"
                    value={loginIdentifier}
                    onChange={(e) => {
                      setLoginIdentifier(e.target.value);
                      setLoginFieldErrors((prev) => ({ ...prev, identifier: undefined }));
                    }}
                    placeholder="Enter username or email"
                    data-testid="saas-login-identifier-input"
                    className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                  />
                  {loginFieldErrors.identifier && (
                    <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">{loginFieldErrors.identifier}</p>
                  )}
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                    Password
                  </label>
                  <input
                    type="password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      setLoginFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }}
                    placeholder="Enter password"
                    data-testid="saas-login-password-input"
                    className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                  />
                  {loginFieldErrors.password && (
                    <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">{loginFieldErrors.password}</p>
                  )}
                </div>
                <div className="sm:col-span-2 flex items-end">
                  <button
                    type="submit"
                    disabled={authBusy}
                    data-testid="saas-login-submit-btn"
                    className="sc-btn sc-btn-primary h-8 w-full"
                  >
                    {authBusy ? 'Signing In…' : 'Sign In'}
                  </button>
                </div>
              </form>
            )}

            {authSubMode === 'register' && (
              <form
                onSubmit={handleRegisterSubmit}
                data-testid="saas-inline-register-form"
                className="space-y-2.5"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Username *
                    </label>
                    <input
                      type="text"
                      value={regUserId}
                      onChange={(e) => {
                        setRegUserId(e.target.value);
                        setRegTouched((prev) => ({ ...prev, userId: true }));
                      }}
                      placeholder="alex-01"
                      data-testid="saas-reg-userid-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {(regTouched.userId || regServerErrors.userId) &&
                      (regServerErrors.userId || liveRegValidation.fieldErrors.userId) && (
                        <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                          {regServerErrors.userId || liveRegValidation.fieldErrors.userId}
                        </p>
                      )}
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Email *
                    </label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => {
                        setRegEmail(e.target.value);
                        setRegTouched((prev) => ({ ...prev, email: true }));
                      }}
                      placeholder="alex@company.com"
                      data-testid="saas-reg-email-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {(regTouched.email || regServerErrors.email) &&
                      (regServerErrors.email || liveRegValidation.fieldErrors.email) && (
                        <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                          {regServerErrors.email || liveRegValidation.fieldErrors.email}
                        </p>
                      )}
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Your Name *
                    </label>
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => {
                        setRegName(e.target.value);
                        setRegTouched((prev) => ({ ...prev, displayName: true }));
                      }}
                      placeholder="Alex Rivera"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {regTouched.displayName && liveRegValidation.fieldErrors.displayName && (
                      <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                        {liveRegValidation.fieldErrors.displayName}
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Team Name *
                    </label>
                    <input
                      type="text"
                      value={regOrgName}
                      onChange={(e) => {
                        setRegOrgName(e.target.value);
                        setRegTouched((prev) => ({ ...prev, orgName: true }));
                      }}
                      placeholder="Acme Web Team"
                      data-testid="saas-reg-org-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {regTouched.orgName && liveRegValidation.fieldErrors.orgName && (
                      <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                        {liveRegValidation.fieldErrors.orgName}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Password *
                    </label>
                    <input
                      type="password"
                      value={regPassword}
                      onChange={(e) => {
                        setRegPassword(e.target.value);
                        setRegTouched((prev) => ({ ...prev, password: true }));
                      }}
                      placeholder="8+ chars with number & symbol"
                      data-testid="saas-reg-password-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {regTouched.password && liveRegValidation.fieldErrors.password && (
                      <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                        {liveRegValidation.fieldErrors.password}
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Confirm Password *
                    </label>
                    <input
                      type="password"
                      value={regConfirmPassword}
                      onChange={(e) => {
                        setRegConfirmPassword(e.target.value);
                        setRegTouched((prev) => ({ ...prev, confirmPassword: true }));
                      }}
                      placeholder="Re-enter password"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    />
                    {regTouched.confirmPassword &&
                      liveRegValidation.fieldErrors.confirmPassword && (
                        <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                          {liveRegValidation.fieldErrors.confirmPassword}
                        </p>
                      )}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Plan
                    </label>
                    <select
                      value={regPlanTier}
                      onChange={(e) => setRegPlanTier(e.target.value as SaaSPlanTier)}
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                    >
                      <option value="FREE">FREE — $0/mo (2 sites · 15 runs/d)</option>
                      <option value="PRO">PRO — $19/mo (5 sites · 100 runs/d)</option>
                      <option value="ENTERPRISE">ENTERPRISE — $49/mo (15 sites · 500 runs/d)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <button
                      type="submit"
                      disabled={authBusy}
                      data-testid="saas-reg-submit-btn"
                      className="sc-btn sc-btn-primary h-8 w-full"
                    >
                      Create &amp; Sign In
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Unified Row 2 Subtoolbar matching 3. Configure & 1. Sites */}
        <div className="sc-subtoolbar py-0 shrink-0">
          <div className="flex items-center gap-5 h-10 overflow-x-auto">
            {(
              [
                {
                  id: 'orgs',
                  label: '1. Workspaces',
                  count: context.organizations.length,
                  icon: Building2,
                },
                {
                  id: 'capacity',
                  label: '2. Usage & Limits',
                  count: orgLedger?.activityLedger.length || 0,
                  icon: Layers,
                },
                {
                  id: 'members',
                  label: '3. Team Members',
                  count: context.activeOrgMembers.length,
                  icon: Users,
                },
                {
                  id: 'apikeys',
                  label: '4. API Keys',
                  count: context.activeOrgApiKeys.length,
                  icon: KeyRound,
                },
                {
                  id: 'audit',
                  label: '5. Activity Log',
                  count: context.recentAuditLogs.length,
                  icon: Shield,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  data-testid={`saas-tab-${tab.id}`}
                  className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'font-semibold text-foreground'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-primary" />
                  <span>{tab.label}</span>
                  <span className="sc-badge bg-[var(--sc-surface-soft)] text-muted-foreground">
                    {tab.count}
                  </span>
                  {active && (
                    <motion.span
                      layoutId="saas-modal-tab-underline"
                      transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-primary"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
            <span>Namespace:</span>
            <span className="font-semibold text-primary">{context.activeOrg.slug}</span>
          </div>
        </div>

        {/* Edge-to-Edge Tab Viewport matching 1. Sites, 2. Compare, 3. Configure, 4. Automate */}
        <div
          data-testid="saas-modal-scroll-viewport"
          className={`flex-1 min-h-0 flex flex-col bg-[var(--sc-surface)] ${
            activeTab === 'capacity'
              ? 'overflow-y-auto overscroll-contain'
              : 'overflow-y-auto lg:overflow-hidden'
          }`}
        >
          {activeTab === 'orgs' && (
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)]">
              <div className="lg:col-span-7 flex flex-col justify-between min-h-0">
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35">
                    <h3 className="font-display text-xs font-semibold text-foreground">
                      1. Your Workspaces ({context.organizations.length})
                    </h3>
                    <span className="text-[11px] text-muted-foreground">
                      Absolute isolated namespaces per team
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
                    {context.organizations.map((org, idx) => {
                      const isActive = org.orgId === context.activeOrg.orgId;
                      const namespaceUrn = `urn:release-gate:workspace:${org.slug}:${org.orgId}`;
                      return (
                        <div
                          key={`${org.orgId}-${idx}`}
                          data-testid={`saas-org-card-${org.orgId}`}
                          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors ${
                            isActive
                              ? 'bg-[var(--sc-accent)]/8'
                              : 'hover:bg-[var(--sc-surface-soft)]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-foreground">
                                {org.name}
                              </span>
                              <span
                                className={`sc-badge ${tierBadgeStyle(
                                  org.planTier
                                )}`}
                              >
                                {org.planTier}
                              </span>
                            </div>
                            <div
                              data-testid={`saas-org-urn-${org.orgId}`}
                              className="mt-0.5 font-mono text-[10px] text-muted-foreground truncate"
                            >
                              {namespaceUrn}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground font-mono tabular-nums">
                              <span>
                                Sites: {org.propertyIds.length} / {org.quotas.maxProperties}
                              </span>
                              <span className="opacity-40">·</span>
                              <span>
                                Today&apos;s Runs: {org.quotas.runsUsedToday} / {org.quotas.maxDailyRuns}
                              </span>
                            </div>
                          </div>

                          <div>
                            {isActive ? (
                              <span className="sc-badge border-[var(--sc-accent)]/35 bg-[var(--sc-accent)]/15 text-[var(--sc-accent)] px-2.5 py-1">
                                <Check className="h-3 w-3" />
                                Active Namespace
                              </span>
                            ) : (
                              <button
                                type="button"
                                data-testid={`saas-switch-org-${org.orgId}`}
                                onClick={() => handleSwitchOrg(org.orgId)}
                                className="sc-btn sc-btn-sm sc-btn-secondary"
                              >
                                Switch →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Create New Workspace Form Bar */}
                <form
                  onSubmit={handleCreateOrg}
                  data-testid="saas-create-org-form"
                  className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/50 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      + Create New Workspace Namespace
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Strict zero-shared-state tenant boundary
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Workspace Name
                      </label>
                      <input
                        type="text"
                        value={newOrgName}
                        onChange={(e) => setNewOrgName(e.target.value)}
                        placeholder="e.g. Storefront Team"
                        data-testid="saas-new-org-name"
                        className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Short ID
                      </label>
                      <input
                        type="text"
                        value={newOrgSlug}
                        onChange={(e) => setNewOrgSlug(e.target.value)}
                        placeholder="storefront"
                        data-testid="saas-new-org-slug"
                        className="studio-input h-8 w-full rounded-lg px-3 text-xs font-mono text-foreground"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-muted-foreground mb-1">
                        Plan
                      </label>
                      <select
                        value={newOrgTier}
                        onChange={(e) => setNewOrgTier(e.target.value as SaaSPlanTier)}
                        data-testid="saas-new-org-tier"
                        className="studio-input h-8 w-full rounded-lg px-2.5 text-xs text-foreground"
                      >
                        <option value="FREE">FREE ($0/mo · 2 sites)</option>
                        <option value="PRO">PRO ($19/mo · 5 sites)</option>
                        <option value="ENTERPRISE">ENTERPRISE ($49/mo · 15 sites)</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2 flex items-end">
                      <button
                        type="submit"
                        disabled={creatingOrg}
                        data-testid="saas-create-org-submit"
                        className="sc-btn sc-btn-primary h-8 w-full"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create</span>
                      </button>
                    </div>
                  </div>
                </form>
              </div>

              <div className="lg:col-span-5 flex flex-col justify-between min-h-0">
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35">
                    <div>
                      <h3 className="font-display text-xs font-semibold text-foreground">
                        2. Namespace Websites ({allProperties.length})
                      </h3>
                    </div>
                    <span
                      data-testid="saas-active-namespace-badge"
                      className="sc-badge border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]"
                    >
                      ISOLATED NAMESPACE
                    </span>
                  </div>

                  {/* Canonical Namespace URN & Prometheus Scrape Target (Text Only for Grafana) */}
                  <div className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/25 px-4 py-2.5 space-y-1.5 text-[11px]">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Namespace URN
                      </span>
                      <code
                        data-testid="saas-active-namespace-urn"
                        className="font-mono text-[10px] text-foreground break-all select-all"
                      >
                        urn:release-gate:workspace:{context.activeOrg.slug}:{context.activeOrg.orgId}
                      </code>
                    </div>
                    <div className="flex flex-col gap-0.5 border-t border-[var(--sc-hairline)] pt-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Prometheus Scrape Path
                      </span>
                      <code
                        data-testid="saas-active-namespace-metrics-path"
                        className="font-mono text-[10px] text-[var(--sc-accent)] break-all select-all"
                      >
                        /metrics/{context.activeOrg.orgId}
                      </code>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
                    {allProperties.map((prop, idx) => {
                      const assigned = context.activeOrg.propertyIds.includes(prop.id);
                      return (
                        <label
                          key={`${prop.id}-${idx}`}
                          className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-[var(--sc-surface-soft)] cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={assigned}
                              disabled={!canManageMembers}
                              onChange={() => handleToggleOrgProperty(prop.id)}
                              data-testid={`saas-org-prop-${prop.id}`}
                              className="accent-[var(--sc-accent)]"
                            />
                            <span className="font-mono font-semibold text-foreground">
                              {prop.id}
                            </span>
                            <span className="truncate text-muted-foreground">
                              {prop.name}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {assigned ? 'NAMESPACE OWNED' : 'UNASSIGNED'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Current Plan Usage
                    </span>
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {context.activeOrg.planTier} Plan Active
                    </span>
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-[var(--sc-hairline)] text-center font-mono tabular-nums">
                    <div className="px-2">
                      <div className="font-sans text-[10px] text-muted-foreground">Websites</div>
                      <div className="mt-0.5 text-xs font-bold text-foreground">
                        {context.activeOrg.propertyIds.length} /{' '}
                        {context.activeOrg.quotas.maxProperties}
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="font-sans text-[10px] text-muted-foreground">Daily Runs</div>
                      <div className="mt-0.5 text-xs font-bold text-foreground">
                        {context.activeOrg.quotas.runsUsedToday} /{' '}
                        {context.activeOrg.quotas.maxDailyRuns}
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="font-sans text-[10px] text-muted-foreground">Visual Diffs</div>
                      <div className="mt-0.5 text-xs font-bold text-foreground">
                        {context.activeOrg.quotas.aiEvaluationsUsedMonth} /{' '}
                        {context.activeOrg.quotas.maxMonthlyAiEvaluations}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'members' && (
            <div className="flex-1 min-h-0 flex flex-col justify-between">
              <form
                onSubmit={handleInviteMember}
                data-testid="saas-invite-member-form"
                className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-foreground">
                    Add Team Member to {context.activeOrg.name}
                  </span>
                  {!canManageMembers && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-300">
                      Only Admins can add or remove members
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      disabled={!canManageMembers || invitingMember}
                      value={inviteIdentifier}
                      onChange={(e) => setInviteIdentifier(e.target.value)}
                      placeholder="Username or email (e.g. alex@company.com)"
                      data-testid="saas-invite-identifier-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground disabled:opacity-50"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      disabled={!canManageMembers || invitingMember}
                      value={inviteDisplayName}
                      onChange={(e) => setInviteDisplayName(e.target.value)}
                      placeholder="Full Name (optional)"
                      data-testid="saas-invite-name-input"
                      className="studio-input h-8 w-full rounded-lg px-3 text-xs text-foreground disabled:opacity-50"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      disabled={!canManageMembers || invitingMember}
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as SaaSOrgRole)}
                      data-testid="saas-invite-role-select"
                      className="studio-input h-8 w-full rounded-lg px-2.5 text-xs text-foreground disabled:opacity-50"
                    >
                      <option value="OWNER">Owner (Full Access)</option>
                      <option value="ADMIN">Admin (Manage Team &amp; Sites)</option>
                      <option value="RELEASE_ENGINEER">Member (Run &amp; Approve Checks)</option>
                      <option value="VIEWER">Viewer (Read Only)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!canManageMembers || invitingMember}
                      data-testid="saas-invite-submit-btn"
                      className="sc-btn sc-btn-primary h-8 w-full"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Add Member</span>
                    </button>
                  </div>
                </div>
              </form>

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 overflow-y-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 sc-table-head">
                      <tr>
                        <th className="px-4 py-2.5">Username</th>
                        <th className="px-3 py-2.5">Name &amp; Email</th>
                        <th className="px-3 py-2.5">Role</th>
                        <th className="px-3 py-2.5">Joined</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sc-hairline)]">
                      {context.activeOrgMembers.map((m) => (
                        <tr key={m.userId} data-testid={`saas-member-row-${m.userId}`} className="hover:bg-[var(--sc-surface-soft)] transition-colors">
                          <td className="px-4 py-2.5 font-mono">
                            <div className="font-semibold text-foreground">{m.userId}</div>
                            <div className="text-[11px] text-muted-foreground">@{m.handle}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-foreground">{m.displayName}</div>
                            <div className="text-[11px] text-muted-foreground">{m.email}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            {canManageMembers ? (
                              <select
                                value={m.role}
                                onChange={(e) =>
                                  handleUpdateMemberRole(
                                    m.userId,
                                    e.target.value as SaaSOrgRole
                                  )
                                }
                                data-testid={`saas-member-role-${m.userId}`}
                                className="studio-input h-7.5 rounded-lg px-2 text-xs text-foreground"
                              >
                                <option value="OWNER">OWNER</option>
                                <option value="ADMIN">ADMIN</option>
                                <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                                <option value="VIEWER">VIEWER</option>
                              </select>
                            ) : (
                              <span
                                className={`sc-badge uppercase ${roleBadgeStyle(
                                  m.role
                                )}`}
                              >
                                {m.role}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                            {new Date(m.joinedAt).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {canManageMembers && m.userId !== context.user.userId && (
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(m.userId)}
                                data-testid={`saas-remove-member-${m.userId}`}
                                className="sc-btn sc-btn-sm sc-btn-ghost hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2.5 flex items-center justify-between text-xs text-muted-foreground font-mono tabular-nums">
                  <span>{context.activeOrgMembers.length} active members in {context.activeOrg.name}</span>
                  <span>Seat Limit: {orgLedger?.limits.maxMembers ?? 25} members</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'apikeys' && (
            <div className="flex-1 min-h-0 flex flex-col justify-between">
              <form
                onSubmit={handleCreateApiKey}
                data-testid="saas-create-apikey-form"
                className="shrink-0 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-foreground">
                    Create Automation API Key ({context.activeOrg.name})
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Use in GitHub Actions or MCP automation scripts
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    disabled={!canManageKeys || creatingKey}
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="Key name (e.g. GitHub Deploy Check)"
                    data-testid="saas-apikey-label-input"
                    className="studio-input h-8 flex-1 rounded-lg px-3 text-xs text-foreground disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!canManageKeys || creatingKey}
                    data-testid="saas-apikey-create-btn"
                    className="sc-btn sc-btn-primary h-8 px-4"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Create API Key</span>
                  </button>
                </div>

                {newlyCreatedSecretKey && (
                  <div
                    data-testid="saas-apikey-secret-banner"
                    className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 border border-emerald-500/25"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Copy your new API key now (shown only once):
                      </div>
                      <code className="block truncate font-mono text-xs text-foreground mt-0.5">
                        {newlyCreatedSecretKey}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(newlyCreatedSecretKey);
                        toast.success('Copied API key to clipboard');
                      }}
                      className="sc-btn sc-btn-sm border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Key</span>
                    </button>
                  </div>
                )}
              </form>

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 overflow-y-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 sc-table-head">
                      <tr>
                        <th className="px-4 py-2.5">Key Name</th>
                        <th className="px-3 py-2.5">Key Prefix</th>
                        <th className="px-3 py-2.5">Permissions</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--sc-hairline)]">
                      {context.activeOrgApiKeys.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                            No API keys created yet. Enter a name above and click Create API Key.
                          </td>
                        </tr>
                      ) : (
                        context.activeOrgApiKeys.map((k) => (
                          <tr key={k.keyId} data-testid={`saas-apikey-row-${k.keyId}`} className="hover:bg-[var(--sc-surface-soft)] transition-colors">
                            <td className="px-4 py-2.5 font-medium text-foreground">
                              {k.label}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-muted-foreground">
                              {k.prefix}…
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                              {k.scopes.join(', ')}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px]">
                              <span
                                className={
                                  k.status === 'ACTIVE'
                                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                    : 'text-rose-700 dark:text-rose-400'
                                }
                              >
                                {k.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {canManageKeys && k.status === 'ACTIVE' && (
                                <button
                                  type="button"
                                  onClick={() => handleRevokeApiKey(k.keyId)}
                                  data-testid={`saas-revoke-key-${k.keyId}`}
                                  className="sc-btn sc-btn-sm sc-btn-ghost hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-400"
                                >
                                  Revoke
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2.5 flex items-center justify-between text-xs text-muted-foreground font-mono tabular-nums">
                  <span>{context.activeOrgApiKeys.filter((k) => k.status === 'ACTIVE').length} active API keys</span>
                  <span>Plan Limit: {orgLedger?.limits.maxApiKeys ?? 10} keys</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'capacity' && (
            <SaaSUsageConsumptionView
              context={context}
              orgLedger={orgLedger}
              allProperties={allProperties}
              ledgerLoading={ledgerLoading}
              onSimulateLimitReached={async () => {
                const lim =
                  orgLedger?.limits.maxDailyRuns || context.activeOrg.quotas.maxDailyRuns;
                await fetch(
                  `/api/v1/saas/orgs/${encodeURIComponent(
                    context.activeOrg.orgId
                  )}/capacity/configure`,
                  {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                      customUsage: { runsUsedToday: lim },
                    }),
                  }
                );
                const trackResp = await fetch(
                  `/api/v1/saas/orgs/${encodeURIComponent(
                    context.activeOrg.orgId
                  )}/activity/track`,
                  {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                      category: 'SYNTHETIC_RUN',
                      action: 'TRIGGER_SYNTHETIC_GATE_RUN',
                      target: 'www.prod.staging',
                    }),
                  }
                );
                const trackData = await trackResp.json().catch(() => ({}));
                if (trackData?.context) {
                  onContextUpdated(trackData.context, sessionToken);
                }
                await refreshOrgLedger();
                if (trackResp.status === 429 || trackData.blockedByCapacity) {
                  toast.error(
                    trackData.verdict?.reason || 'Action paused: plan limit reached'
                  );
                }
              }}
              onResetCounters={async () => {
                await fetch(
                  `/api/v1/saas/orgs/${encodeURIComponent(
                    context.activeOrg.orgId
                  )}/capacity/configure`,
                  {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                      resetCounters: true,
                    }),
                  }
                );
                await refreshOrgLedger();
                toast.success(`Reset usage counters for ${context.activeOrg.name}`);
              }}
              onChangePlanTier={async (nextTier) => {
                const resp = await fetch(
                  `/api/v1/saas/orgs/${encodeURIComponent(
                    context.activeOrg.orgId
                  )}/capacity/configure`,
                  {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                      planTier: nextTier,
                    }),
                  }
                );
                if (resp.ok) {
                  await refreshOrgLedger();
                  toast.success(
                    `Switched ${context.activeOrg.name} consumption tier to ${nextTier}`
                  );
                }
              }}
              onRecordMeteredEvent={async (mode) => {
                const resp = await fetch(
                  `/api/v1/saas/orgs/${encodeURIComponent(
                    context.activeOrg.orgId
                  )}/consumption/record`,
                  {
                    method: 'POST',
                    headers: authHeaders,
                    body: JSON.stringify({
                      mode,
                      target: context.activeOrg.propertyIds[0] || 'www.prod.staging',
                      popCode: 'IAD',
                    }),
                  }
                );
                const data = await resp.json().catch(() => ({}));
                if (data?.context) {
                  onContextUpdated(data.context, sessionToken);
                }
                await refreshOrgLedger();
                if (resp.status === 429 || data?.blockedByCapacity) {
                  toast.error(
                    data?.verdict?.reason ||
                      'Declined (429): 100% Plan Capacity Limit Reached (0 credits debited)'
                  );
                } else if (mode === 'ZERO_COST_WAIVER') {
                  toast.success(
                    'Recorded 0.1% Pixel Cost-Gate Waiver ($0.00 / 0 credits debited · 8 credits saved)'
                  );
                } else if (mode === 'AI_VISUAL_EVAL') {
                  toast.success('Posted Visual AI Diff Debit (−2 credits) to Bank Statement');
                } else {
                  toast.success('Posted Synthetic Gate Run Debit (−10 credits) to Bank Statement');
                }
              }}
            />
          )}

          {activeTab === 'audit' && (
            <div className="flex-1 min-h-0 flex flex-col justify-between overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 sc-table-head">
                    <tr>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-3 py-2.5">Action</th>
                      <th className="px-3 py-2.5">Team Member</th>
                      <th className="px-4 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--sc-hairline)]">
                    {context.recentAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-10 text-center text-muted-foreground">
                          No recent team changes recorded in this session.
                        </td>
                      </tr>
                    ) : (
                      context.recentAuditLogs.map((log, idx) => (
                        <tr key={`${log.id}-${idx}`} className="hover:bg-[var(--sc-surface-soft)] transition-colors">
                          <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                            {new Date(log.at).toLocaleTimeString()}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-primary">
                            {log.action}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-foreground">
                            {log.actorUserId} ({log.actorEmail})
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {log.summary}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="shrink-0 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/35 px-4 py-2.5 flex items-center justify-between text-xs text-muted-foreground font-mono tabular-nums">
                <span>Showing {context.recentAuditLogs.length} recent workspace events</span>
                <span>Workspace: {context.activeOrg.name}</span>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export interface SaaSLoginGateViewProps {
  context?: SaaSSessionContext;
  demoPersonas?: DemoPersonaSummary[];
  onAuthenticated: (nextContext: SaaSSessionContext, token: string | null) => void;
}

interface CutoverStageSnapshot {
  id: 'headers' | 'cookies' | 'visual';
  rangeStart: number;
  rangeEnd: number;
  kicker: string;
  title: string;
  verdictBadge: 'ALIGNED' | 'DRIFT DETECTED' | 'COST-GATED AI';
  summary: string;
  candidateLabel: string;
  baselineLabel: string;
  rows: Array<{
    field: string;
    candidate: string;
    baseline: string;
    status: 'MATCH' | 'NORMALIZED' | 'BLOCKER' | 'COST_GATE';
  }>;
}

const CUTOVER_STAGE_SNAPSHOTS: CutoverStageSnapshot[] = [
  {
    id: 'headers',
    rangeStart: 0,
    rangeEnd: 34,
    kicker: 'CHECK 1 · PAGE HEADERS & REDIRECTS',
    title: 'Verify Page Status, Caching & Redirects',
    verdictBadge: 'ALIGNED',
    summary:
      'Checks that page status codes, caching times, and redirects match your live website.',
    candidateLabel: 'New Preview',
    baselineLabel: 'Live Website',
    rows: [
      {
        field: 'Page Status',
        candidate: '200 OK · Fast Load',
        baseline: '200 OK · Fast Load',
        status: 'MATCH',
      },
      {
        field: 'Browser Cache',
        candidate: 'Cached for 1 hour',
        baseline: 'Cached for 1 hour',
        status: 'MATCH',
      },
      {
        field: 'Redirect Link',
        candidate: 'preview.example.com/en-us',
        baseline: 'www.example.com/en-us',
        status: 'NORMALIZED',
      },
      {
        field: 'HTTPS Security',
        candidate: 'Enabled (Strict HTTPS)',
        baseline: 'Enabled (Strict HTTPS)',
        status: 'MATCH',
      },
    ],
  },
  {
    id: 'cookies',
    rangeStart: 35,
    rangeEnd: 67,
    kicker: 'CHECK 2 · LOGIN & SESSION COOKIES',
    title: 'Keep User Logins Safe & Working',
    verdictBadge: 'DRIFT DETECTED',
    summary:
      'Spots missing security flags on login cookies before users get signed out.',
    candidateLabel: 'New Preview Cookies',
    baselineLabel: 'Live Website Cookies',
    rows: [
      {
        field: 'Bot Protection',
        candidate: 'Secure · Protected',
        baseline: 'Secure · Protected',
        status: 'MATCH',
      },
      {
        field: 'Login Session',
        candidate: 'Missing Secure Flag',
        baseline: 'Secure · Strict Mode',
        status: 'BLOCKER',
      },
      {
        field: 'Region Cookie',
        candidate: 'Domain=.example.com',
        baseline: 'Domain=.example.com',
        status: 'MATCH',
      },
      {
        field: 'Safe Share Link',
        candidate: 'Passwords hidden automatically',
        baseline: 'Safe to share in Slack',
        status: 'NORMALIZED',
      },
    ],
  },
  {
    id: 'visual',
    rangeStart: 68,
    rangeEnd: 100,
    kicker: 'CHECK 3 · VISUAL PAGE COMPARISON',
    title: 'Spot Layout Shifts & Broken Buttons',
    verdictBadge: 'COST-GATED AI',
    summary:
      'Takes a real browser screenshot and highlights only the parts of the page that moved.',
    candidateLabel: 'New Preview Screen',
    baselineLabel: 'Live Website Screen',
    rows: [
      {
        field: 'Page Screenshot',
        candidate: '1280×760 Desktop View',
        baseline: '1280×760 Desktop View',
        status: 'MATCH',
      },
      {
        field: 'Quick Pixel Check',
        candidate: 'Skips AI when identical',
        baseline: '$0 cost for matching pages',
        status: 'COST_GATE',
      },
      {
        field: 'Smart Layout Check',
        candidate: 'Highlights moved sections',
        baseline: 'Flags broken text or buttons',
        status: 'NORMALIZED',
      },
      {
        field: 'One-Click Approve',
        candidate: 'Click Accept on planned updates',
        baseline: 'Marks release Ready',
        status: 'MATCH',
      },
    ],
  },
];

export const SaaSLoginGateView: React.FC<SaaSLoginGateViewProps> = ({
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [stageTab, setStageTab] = useState<'architecture' | 'interactive' | 'workflow' | 'plans'>(
    'architecture'
  );
  const authCardRef = useRef<HTMLDivElement>(null);
  const heroStageRef = useRef<HTMLElement>(null);
  const scrubVideoRef = useRef<HTMLVideoElement>(null);

  // Scrollcraft scroll progress (--sc-p) & fine-pointer depth tracking (--sc-mx, --sc-my)
  const [scrollProgress, setScrollProgress] = useState(0);
  const [pointerOffset, setPointerOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Interactive 3-Dimension Edge Cutover Scrubbing Stage State (Engineered Peak)
  const [scrubPercent, setScrubPercent] = useState<number>(74);
  const [selectedPopId, setSelectedPopId] = useState<string>('nrt-tokyo');

  // Login Form State (zero hardcoded credentials or pre-filled orgs)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginTouched, setLoginTouched] = useState<{
    identifier?: boolean;
    password?: boolean;
  }>({});
  const [loginServerErrors, setLoginServerErrors] = useState<{
    identifier?: string;
    password?: string;
    general?: string;
  }>({});

  // Registration Form State with Real-Time + Server Validation
  const [regUserId, setRegUserId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regOrgName, setRegOrgName] = useState('');
  const [regPlanTier, setRegPlanTier] = useState<SaaSPlanTier>('PRO');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regTouched, setRegTouched] = useState<
    Partial<Record<RegistrationFieldKey, boolean>>
  >({});
  const [regAvailability, setRegAvailability] = useState<{
    userIdAvailable?: boolean;
    emailAvailable?: boolean;
    normalizedUserId?: string;
    normalizedOrgSlug?: string;
    serverFieldErrors: Partial<Record<RegistrationFieldKey, string>>;
  }>({ serverFieldErrors: {} });

  const [busy, setBusy] = useState(false);

  const selectedPop = useMemo(
    () =>
      resolveExecutionPopOption(selectedPopId) ||
      GLOBAL_EXECUTION_POPS[0] || {
        id: 'pop-nrt',
        popCode: 'NRT',
        city: 'Tokyo, JP',
        regionGroup: 'APAC',
        awsRegion: 'ap-northeast-1',
        stagingEdgeIp: '23.54.12.88',
        prodEdgeIp: '23.54.12.90',
      },
    [selectedPopId]
  );

  const activeStageSnapshot = useMemo<CutoverStageSnapshot>(() => {
    if (scrubPercent <= 34) return CUTOVER_STAGE_SNAPSHOTS[0];
    if (scrubPercent <= 67) return CUTOVER_STAGE_SNAPSHOTS[1];
    return CUTOVER_STAGE_SNAPSHOTS[2];
  }, [scrubPercent]);

  // Synchronize video playhead when user drags the Cutover Scrubbing Stage slider
  useEffect(() => {
    const vid = scrubVideoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const targetTime = (scrubPercent / 100) * vid.duration;
    if (Math.abs(vid.currentTime - targetTime) > 0.15) {
      vid.currentTime = targetTime;
    }
  }, [scrubPercent]);

  // Scrollcraft 60fps scroll progress tracker (writes only transform-driving state via rAF)
  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        const vh = Math.max(window.innerHeight, 600);
        const p = Math.min(1, Math.max(0, y / vh));
        setScrollProgress(Number(p.toFixed(3)));
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const liveLoginValidation = useMemo(
    () => validateSaaSLoginInput({ identifier, password }),
    [identifier, password]
  );

  const liveRegValidation = useMemo(
    () =>
      validateSaaSRegistrationInput({
        userId: regUserId,
        email: regEmail,
        displayName: regName,
        orgName: regOrgName,
        password: regPassword,
        confirmPassword: regConfirmPassword,
      }),
    [regUserId, regEmail, regName, regOrgName, regPassword, regConfirmPassword]
  );

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(regPassword),
    [regPassword]
  );

  // Live debounced availability check against backend store
  useEffect(() => {
    if (mode !== 'register') return;
    if (!regUserId.trim() && !regEmail.trim() && !regOrgName.trim()) return;
    const timer = setTimeout(() => {
      fetch('/api/v1/saas/auth/check-availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: regUserId.trim() || undefined,
          email: regEmail.trim() || undefined,
          orgName: regOrgName.trim() || undefined,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) {
            setRegAvailability({
              userIdAvailable: data.userIdAvailable,
              emailAvailable: data.emailAvailable,
              normalizedUserId: data.normalizedUserId,
              normalizedOrgSlug: data.normalizedOrgSlug,
              serverFieldErrors: data.fieldErrors || {},
            });
          }
        })
        .catch(() => undefined);
    }, 220);
    return () => clearTimeout(timer);
  }, [mode, regUserId, regEmail, regOrgName]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginTouched({ identifier: true, password: true });
    if (!liveLoginValidation.valid) {
      toast.error(
        liveLoginValidation.firstError || 'Please enter a valid User ID / Email and Password.'
      );
      return;
    }
    setLoginServerErrors({});
    setBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        setLoginServerErrors({
          ...(data.fieldErrors || {}),
          general: data.error || 'Invalid User ID, Email, or Password',
        });
        toast.error(data.error || 'Invalid User ID, Email, or Password');
        return;
      }
      onAuthenticated(data.context, data.sessionToken || null);
      toast.success(
        `Signed in to ${data.context.activeOrg.name} as ${data.context.user.userId}`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegTouched({
      userId: true,
      email: true,
      displayName: true,
      orgName: true,
      password: true,
      confirmPassword: true,
    });

    if (!liveRegValidation.valid) {
      toast.error(
        liveRegValidation.firstError || 'Please fix the highlighted validation errors before signing up.'
      );
      return;
    }

    setBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: regUserId.trim(),
          email: regEmail.trim(),
          displayName: regName.trim(),
          password: regPassword,
          confirmPassword: regConfirmPassword,
          orgName: regOrgName.trim(),
          planTier: regPlanTier,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        if (data.fieldErrors) {
          setRegAvailability((prev) => ({
            ...prev,
            serverFieldErrors: { ...prev.serverFieldErrors, ...data.fieldErrors },
          }));
        }
        toast.error(data.error || 'Account registration failed');
        return;
      }
      onAuthenticated(data.context, data.sessionToken || null);
      toast.success(
        `Welcome ${data.context.user.userId}! Workspace ${data.context.activeOrg.name} is ready.`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const userIdError =
    (regTouched.userId && liveRegValidation.fieldErrors.userId) ||
    regAvailability.serverFieldErrors.userId;
  const emailError =
    (regTouched.email && liveRegValidation.fieldErrors.email) ||
    regAvailability.serverFieldErrors.email;
  const nameError =
    regTouched.displayName && liveRegValidation.fieldErrors.displayName;
  const orgError =
    regTouched.orgName && liveRegValidation.fieldErrors.orgName;
  const passError =
    regTouched.password && liveRegValidation.fieldErrors.password;
  const confirmError =
    regTouched.confirmPassword && liveRegValidation.fieldErrors.confirmPassword;

  return (
    <div
      data-testid="saas-fullscreen-login-gate"
      className="sc-ground-dark relative min-h-screen lg:h-screen lg:overflow-hidden w-full flex flex-col selection:bg-primary selection:text-primary-foreground"
      style={
        {
          '--sc-p': scrollProgress,
          '--sc-mx': pointerOffset.x,
          '--sc-my': pointerOffset.y,
        } as React.CSSProperties
      }
    >
      {/* Atmospheric Editorial Ribbon Backdrop (Subtle Obsidian Blend) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <img
          src={heroSculptureImg}
          alt=""
          className="h-full w-full object-cover opacity-35 mix-blend-screen scale-105"
          style={{
            transform:
              'translate3d(calc(var(--sc-mx, 0) * -10px), calc(var(--sc-my, 0) * -6px), 0) scale(1.06)',
            transition: 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)',
            maskImage:
              'radial-gradient(ellipse 80% 75% at 32% 48%, rgba(0,0,0,0.95) 15%, rgba(0,0,0,0.28) 65%, transparent 100%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 80% 75% at 32% 48%, rgba(0,0,0,0.95) 15%, rgba(0,0,0,0.28) 65%, transparent 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(880px circle at 18% 20%, rgba(56, 189, 248, 0.08), transparent 68%)',
          }}
        />
      </div>

      {/* Top Bar: Borderless Floating Header with Motion Sliding Tab Indicator */}
      <header className="shrink-0 relative z-30 border-b border-white/[0.1] bg-[var(--sc-canvas)]/92 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-5 sm:px-8">
          <button
            type="button"
            onClick={() => setStageTab('architecture')}
            className="flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-[var(--sc-ink)] cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--sc-accent)] shadow-[0_0_12px_var(--sc-accent)]" />
            <span>Release Gate</span>
          </button>

          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-7 text-xs font-medium"
          >
            {[
              { id: 'architecture', label: '1. Overview' },
              { id: 'interactive', label: '2. Live Example' },
              { id: 'workflow', label: '3. How It Works' },
              { id: 'plans', label: '4. Plans' },
            ].map((tab) => {
              const active = stageTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`landing-stage-tab-${tab.id}`}
                  onClick={() =>
                    setStageTab(tab.id as 'architecture' | 'interactive' | 'workflow' | 'plans')
                  }
                  className={`relative h-14 px-1 text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center ${
                    active
                      ? 'text-[var(--sc-ink)] font-semibold'
                      : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <motion.div
                      layoutId="landing-nav-underline"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-sm bg-[var(--sc-accent)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setMode((prev) => (prev === 'register' ? 'login' : 'register'));
              }}
              data-testid="saas-nav-signin-btn"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--sc-accent)] px-3.5 text-xs font-semibold text-[var(--sc-accent-ink)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 shadow-[0_4px_18px_-4px_rgba(56,189,248,0.45)]"
            >
              <span>{mode === 'register' ? 'Sign In' : 'Create Account'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Open Asymmetric Split Stage: Architectural Left Canvas + Floating Studio Glass Auth Sheet */}
      <section
        id="product-overview"
        ref={heroStageRef}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          setPointerOffset({
            x: Number(nx.toFixed(3)),
            y: Number(ny.toFixed(3)),
          });
        }}
        className="relative flex-1 min-h-0 overflow-y-auto lg:overflow-hidden px-5 sm:px-8 py-4 lg:py-5 flex flex-col"
      >
        <div className="relative mx-auto grid flex-1 min-h-0 w-full max-w-7xl grid-cols-1 gap-8 lg:grid-cols-12 items-stretch">
          {/* Left 7 Columns: Open Unboxed Product Tour Canvas (Zero Outer Box) */}
          <div
            data-testid="landing-left-stage-frame"
            className="lg:col-span-7 flex flex-col justify-between h-full min-h-[640px] lg:min-h-0 py-1 pr-0 lg:pr-4"
          >
            {/* Zone A: Persistent Editorial Headline Anchor */}
            <div className="shrink-0 space-y-2.5 pb-4 border-b border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tracking-wider text-[var(--sc-ink-soft)]">
                <div>
                  <span className="text-[var(--sc-accent)] font-semibold">
                    WEBSITE RELEASE CHECKER
                  </span>
                  <span className="mx-2 opacity-40">·</span>
                  <span>PRIVATE WORKSPACES</span>
                  <span className="mx-2 opacity-40">·</span>
                  <span>VISUAL COMPARISON</span>
                </div>
                <span className="text-[var(--sc-ink)] font-semibold tabular-nums">
                  {selectedPop.city}
                </span>
              </div>

              <div className="space-y-1.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sc-ink)] leading-[1.08] text-balance">
                  Catch Website Issues Before Your Users Do.
                </h1>
                <p className="text-xs sm:text-[13px] text-[var(--sc-ink-soft)] leading-relaxed max-w-2xl">
                  Compare your <strong className="text-[var(--sc-ink)] font-medium">New Preview vs. Live Website</strong>{' '}
                  in one click — checking page links, login cookies, and visual layout automatically.
                </p>
              </div>

              {/* Mobile-only Stage Switcher */}
              <div
                className="flex md:hidden items-center gap-1 rounded-lg bg-white/[0.06] p-1 border border-white/[0.08]"
                role="tablist"
                aria-label="Inspection stage views"
              >
                {[
                  { id: 'architecture', short: '1. Overview' },
                  { id: 'interactive', short: '2. Example' },
                  { id: 'workflow', short: '3. Steps' },
                  { id: 'plans', short: '4. Plans' },
                ].map((tab) => {
                  const active = stageTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() =>
                        setStageTab(
                          tab.id as 'architecture' | 'interactive' | 'workflow' | 'plans'
                        )
                      }
                      className={`flex-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--sc-accent)] text-[var(--sc-accent-ink)] font-semibold'
                          : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)]'
                      }`}
                    >
                      {tab.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Zone B: Animated Unboxed Content Viewport */}
            <div className="flex-1 min-h-0 flex flex-col py-4">
              <AnimatePresence mode="wait">
                {stageTab === 'architecture' && (
                  <motion.div
                    key="architecture"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    className="flex-1 flex flex-col justify-between gap-4"
                    data-testid="stage-panel-architecture"
                  >
                    {/* Sub-block 1: Floating Test Location Pills */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[var(--sc-ink)]">
                            1. Pick a Test Location
                          </div>
                          <div className="text-xs text-[var(--sc-ink-soft)]">
                            Check how your site loads for visitors around the world.
                          </div>
                        </div>
                        <span className="font-mono text-xs text-[var(--sc-accent)] font-semibold tabular-nums">
                          {selectedPop.popCode} · {selectedPop.city}
                        </span>
                      </div>

                      <div
                        className="grid grid-cols-3 sm:grid-cols-6 gap-2"
                        role="group"
                        aria-label="Select Test Location"
                      >
                        {GLOBAL_EXECUTION_POPS.slice(0, 6).map((pop) => {
                          const active = pop.id === selectedPop.id;
                          return (
                            <button
                              key={pop.id}
                              type="button"
                              onClick={() => setSelectedPopId(pop.id)}
                              data-testid={`hero-pop-pill-${pop.popCode}`}
                              className={`relative flex flex-col items-start justify-between rounded-xl px-3 py-2 font-mono text-left transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--sc-accent)]/18 text-[var(--sc-accent)] ring-1 ring-[var(--sc-accent)]/50'
                                  : 'bg-white/[0.06] text-[var(--sc-ink-soft)] hover:bg-white/[0.11] hover:text-[var(--sc-ink)]'
                              }`}
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className={`text-xs font-bold ${active ? 'text-[var(--sc-accent)]' : 'text-[var(--sc-ink)]'}`}>
                                  {pop.popCode}
                                </span>
                                <Globe className="h-3 w-3 shrink-0" />
                              </div>
                              <span className="text-[11px] truncate w-full mt-0.5">
                                {pop.city}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Sub-block 2: Borderless Translucent Command Ribbon */}
                    <div className="rounded-xl bg-white/[0.045] px-4 py-3 font-mono text-xs space-y-1.5 backdrop-blur-md">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--sc-ink-soft)]">
                        <span>Shareable test command (passwords hidden automatically)</span>
                        <span className="tabular-nums text-[var(--sc-ink)]">
                          Preview: {selectedPop.stagingEdgeIp} · Live: {selectedPop.prodEdgeIp}
                        </span>
                      </div>
                      <code className="block overflow-x-auto text-xs text-[var(--sc-accent)] whitespace-nowrap py-0.5">
                        curl -sS -D - -o /dev/null --resolve &quot;www.example.com:443:
                        {selectedPop.stagingEdgeIp}&quot; &quot;https://www.example.com/&quot;
                      </code>
                    </div>

                    {/* Sub-block 3: Open 3-Column Editorial Check Matrix (Hairline Dividers Only, Zero Outer Box) */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
                      <div className="py-2 sm:pr-4 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="font-display text-lg font-bold text-[var(--sc-accent)]">
                            01
                          </div>
                          <div className="text-xs font-semibold text-[var(--sc-ink)]">
                            Redirects &amp; Speed
                          </div>
                          <p className="text-[11px] text-[var(--sc-ink-soft)] leading-relaxed">
                            Makes sure pages load fast and redirect to the right place.
                          </p>
                        </div>
                        <div className="flex-1 flex flex-col justify-evenly divide-y divide-white/[0.06] my-2 font-mono text-[11px]">
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Page Status</span>
                            <span className="text-[var(--sc-ink)]">200 OK</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Redirects</span>
                            <span className="text-[var(--sc-ink)]">Auto-Matched</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">HTTPS</span>
                            <span className="text-[var(--sc-ink)]">Verified</span>
                          </div>
                        </div>
                        <div className="font-mono text-[10px] text-emerald-400">
                          ✓ Checked Automatically
                        </div>
                      </div>

                      <div className="py-2 sm:px-4 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="font-display text-lg font-bold text-[var(--sc-accent)]">
                            02
                          </div>
                          <div className="text-xs font-semibold text-[var(--sc-ink)]">
                            Cookie Safety
                          </div>
                          <p className="text-[11px] text-[var(--sc-ink-soft)] leading-relaxed">
                            Protects user sign-in sessions and shopping carts from breaking.
                          </p>
                        </div>
                        <div className="flex-1 flex flex-col justify-evenly divide-y divide-white/[0.06] my-2 font-mono text-[11px]">
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Login Cookie</span>
                            <span className="text-[var(--sc-ink)]">Protected</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">HTTPS Lock</span>
                            <span className="text-[var(--sc-ink)]">Enforced</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Share Links</span>
                            <span className="text-[var(--sc-ink)]">Secrets Hidden</span>
                          </div>
                        </div>
                        <div className="font-mono text-[10px] text-emerald-400">
                          ✓ Zero Broken Sessions
                        </div>
                      </div>

                      <div className="py-2 sm:pl-4 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="font-display text-lg font-bold text-[var(--sc-accent)]">
                            03
                          </div>
                          <div className="text-xs font-semibold text-[var(--sc-ink)]">
                            Visual Screenshot Diff
                          </div>
                          <p className="text-[11px] text-[var(--sc-ink-soft)] leading-relaxed">
                            Compares screenshots side-by-side and highlights what moved.
                          </p>
                        </div>
                        <div className="flex-1 flex flex-col justify-evenly divide-y divide-white/[0.06] my-2 font-mono text-[11px]">
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Screen Size</span>
                            <span className="text-[var(--sc-ink)]">1280×760 HD</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Same Screen</span>
                            <span className="text-[var(--sc-ink)]">$0 Cost</span>
                          </div>
                          <div className="flex items-center justify-between py-1.5">
                            <span className="text-[var(--sc-ink-soft)]">Approval</span>
                            <span className="text-[var(--sc-ink)]">1-Click Accept</span>
                          </div>
                        </div>
                        <div className="font-mono text-[10px] text-[var(--sc-accent)]">
                          ✦ Instant Highlights
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {stageTab === 'interactive' && (
                  <motion.div
                    key="interactive"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    id="cutover-scrub-stage"
                    data-testid="scrollcraft-ground-inversion-peak"
                    className="flex-1 flex flex-col justify-between gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[var(--sc-ink)]">
                          2. Interactive Comparison Example
                        </div>
                        <div className="text-xs text-[var(--sc-ink-soft)]">
                          Click a check below or drag the slider to see a sample report.
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.05] p-1">
                        {CUTOVER_STAGE_SNAPSHOTS.map((snap) => {
                          const isCurrent = activeStageSnapshot.id === snap.id;
                          const midPoint = Math.round((snap.rangeStart + snap.rangeEnd) / 2);
                          return (
                            <button
                              key={snap.id}
                              type="button"
                              onClick={() => setScrubPercent(midPoint)}
                              data-testid={`scrub-stage-btn-${snap.id}`}
                              className={`relative h-7 rounded-md px-3 font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                isCurrent
                                  ? 'text-[var(--sc-accent-ink)] font-semibold'
                                  : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)]'
                              }`}
                            >
                              {isCurrent && (
                                <motion.span
                                  layoutId="scrub-stage-pill"
                                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                  className="absolute inset-0 rounded-md bg-[var(--sc-accent)] -z-0"
                                />
                              )}
                              <span className="relative z-10">
                                {snap.id === 'headers'
                                  ? '1. Headers'
                                  : snap.id === 'cookies'
                                  ? '2. Cookies'
                                  : '3. Visuals'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/[0.045] px-4 py-3 space-y-2 backdrop-blur-md">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                        <span className="font-medium text-[var(--sc-ink)]">
                          {activeStageSnapshot.kicker}
                        </span>
                        <span className="text-[var(--sc-accent)] font-semibold tabular-nums">
                          Step: {scrubPercent}% · Result: {activeStageSnapshot.verdictBadge}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={scrubPercent}
                        aria-label="Scrub cutover verification timeline"
                        data-testid="cutover-scrub-slider"
                        onChange={(e) => setScrubPercent(Number(e.target.value))}
                        className="w-full accent-[var(--sc-accent)] cursor-pointer"
                      />
                    </div>

                    <div className="flex-1 overflow-x-auto flex flex-col justify-between">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/[0.12] bg-white/[0.04] font-mono text-[11px] uppercase tracking-wider text-[var(--sc-ink-soft)]">
                          <tr>
                            <th className="px-3 py-2.5">What We Checked</th>
                            <th className="px-3 py-2.5">{activeStageSnapshot.candidateLabel}</th>
                            <th className="px-3 py-2.5">{activeStageSnapshot.baselineLabel}</th>
                            <th className="px-3 py-2.5 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.07] font-mono text-xs">
                          {activeStageSnapshot.rows.map((row) => (
                            <tr key={row.field}>
                              <td className="px-3 py-3 font-medium text-[var(--sc-ink)]">
                                {row.field}
                              </td>
                              <td className="px-3 py-3 text-[var(--sc-ink-soft)]">
                                {row.candidate}
                              </td>
                              <td className="px-3 py-3 text-[var(--sc-ink-soft)]">
                                {row.baseline}
                              </td>
                              <td className="px-3 py-3 text-right font-semibold">
                                <span
                                  className={
                                    row.status === 'BLOCKER'
                                      ? 'text-rose-400'
                                      : row.status === 'COST_GATE'
                                      ? 'text-[var(--sc-accent)]'
                                      : 'text-emerald-400'
                                  }
                                >
                                  {row.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="border-t border-white/[0.08] pt-2.5 px-3 flex items-center justify-between gap-4 text-xs">
                        <span className="text-[var(--sc-ink-soft)] truncate">
                          {activeStageSnapshot.summary}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--sc-ink)] shrink-0 tabular-nums">
                          4 of 4 checks complete
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {stageTab === 'workflow' && (
                  <motion.div
                    key="workflow"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    id="how-it-works"
                    className="flex-1 flex flex-col justify-between gap-4"
                    data-testid="stage-panel-workflow"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[var(--sc-ink)]">
                          3. Four Simple Steps to Safe Releases
                        </div>
                        <div className="text-xs text-[var(--sc-ink-soft)]">
                          From picking your website to approving changes in seconds.
                        </div>
                      </div>
                      <span className="font-mono text-xs text-[var(--sc-accent)] font-semibold">
                        Ready in 60 Seconds
                      </span>
                    </div>

                    {/* Open Cross-Hairline 2x2 Architectural Grid (Zero Card Boxes) */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2">
                      {[
                        {
                          num: '01',
                          phase: 'PICK YOUR SITE',
                          title: 'Choose Website & Location',
                          desc: 'Select the website you want to test and pick a visitor location.',
                          contract: '9 Global Test Locations',
                          icon: Globe,
                          cellBorder: 'sm:border-r sm:border-b border-white/[0.08]',
                        },
                        {
                          num: '02',
                          phase: 'RUN LIVE CHECK',
                          title: 'Compare Preview vs. Live',
                          desc: 'We open both versions in a real browser and capture pages & cookies.',
                          contract: 'One-Click Browser Test',
                          icon: Play,
                          cellBorder: 'sm:border-b border-white/[0.08]',
                        },
                        {
                          num: '03',
                          phase: 'REVIEW CHANGES',
                          title: 'Spot Differences Instantly',
                          desc: 'See side-by-side highlights of any changed headers, cookies, or layouts.',
                          contract: 'Clear Visual Highlights',
                          icon: SlidersHorizontal,
                          cellBorder: 'sm:border-r border-white/[0.08]',
                        },
                        {
                          num: '04',
                          phase: 'APPROVE & SHIP',
                          title: 'Accept Planned Updates',
                          desc: 'Click Accept on intentional changes to mark your release Ready to Go.',
                          contract: 'Private Team Workspace',
                          icon: Terminal,
                          cellBorder: '',
                        },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <div
                            key={item.phase}
                            className={`p-5 flex flex-col justify-between space-y-2.5 border-b sm:border-b-0 ${item.cellBorder}`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="font-display text-lg font-bold text-[var(--sc-accent)]">
                                  {item.num}{' '}
                                  <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--sc-ink-soft)] ml-1">
                                    {item.phase}
                                  </span>
                                </span>
                                <Icon className="h-3.5 w-3.5 text-[var(--sc-ink-soft)]" />
                              </div>
                              <h3 className="text-sm font-semibold text-[var(--sc-ink)]">
                                {item.title}
                              </h3>
                              <p className="text-xs text-[var(--sc-ink-soft)] leading-relaxed">
                                {item.desc}
                              </p>
                            </div>
                            <div className="font-mono text-[11px] text-[var(--sc-ink)] truncate">
                              → {item.contract}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}

                {stageTab === 'plans' && (
                  <motion.div
                    key="plans"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    id="pricing-tiers"
                    className="flex-1 flex flex-col justify-between gap-4"
                    data-testid="stage-panel-plans"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[var(--sc-ink)]">
                          4. 3 Affordable Workspace Plans
                        </div>
                        <div className="text-xs text-[var(--sc-ink-soft)]">
                          Simple, predictable lower limits with private workspaces and $0 cost-gated identical visual diffs.
                        </div>
                      </div>
                      <span className="font-mono text-xs text-[var(--sc-accent)] font-semibold">
                        Selected: {regPlanTier} Plan
                      </span>
                    </div>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
                      {[
                        {
                          tier: 'FREE' as SaaSPlanTier,
                          title: 'For Personal & Side Projects',
                          price: '$0 / mo',
                          specs: [
                            { label: 'Websites', val: '2 Sites' },
                            { label: 'Daily Checks', val: '15 / Day' },
                            { label: 'Visual Checks', val: '30 / Month' },
                            { label: 'Checks / Site', val: '5 Checks' },
                            { label: 'API Keys', val: '1 Key' },
                            { label: 'Team Size', val: '1 Seat' },
                            { label: 'Limit Alert', val: 'Auto-Pause' },
                          ],
                        },
                        {
                          tier: 'PRO' as SaaSPlanTier,
                          title: 'For Small & Growing Teams',
                          price: '$19 / mo',
                          specs: [
                            { label: 'Websites', val: '5 Sites' },
                            { label: 'Daily Checks', val: '100 / Day' },
                            { label: 'Visual Checks', val: '300 / Month' },
                            { label: 'Checks / Site', val: '15 Checks' },
                            { label: 'API Keys', val: '5 Keys' },
                            { label: 'Team Size', val: '5 Seats' },
                            { label: 'Limit Alert', val: 'Auto-Pause' },
                          ],
                        },
                        {
                          tier: 'ENTERPRISE' as SaaSPlanTier,
                          title: 'For Production Teams',
                          price: '$49 / mo',
                          specs: [
                            { label: 'Websites', val: '15 Sites' },
                            { label: 'Daily Checks', val: '500 / Day' },
                            { label: 'Visual Checks', val: '1,500 / Month' },
                            { label: 'Checks / Site', val: '40 Checks' },
                            { label: 'API Keys', val: '15 Keys' },
                            { label: 'Team Size', val: '15 Seats' },
                            { label: 'Limit Alert', val: 'Auto-Pause' },
                          ],
                        },
                      ].map((plan) => {
                        const isSelected = regPlanTier === plan.tier;
                        return (
                          <div
                            key={plan.tier}
                            className={`px-4 py-3 flex flex-col justify-between gap-3 rounded-xl transition-colors ${
                              isSelected ? 'bg-[var(--sc-accent)]/10' : ''
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-xs font-bold text-[var(--sc-accent)]">
                                  {plan.tier}
                                </span>
                                <span className="font-mono text-xs font-bold text-[var(--sc-ink)] tabular-nums">
                                  {plan.price}
                                </span>
                              </div>
                              <h3 className="text-xs font-semibold text-[var(--sc-ink)]">
                                {plan.title}
                              </h3>
                            </div>

                            <div className="flex-1 flex flex-col justify-center divide-y divide-white/[0.06] py-1 font-mono text-[11px]">
                              {plan.specs.map((spec) => (
                                <div
                                  key={spec.label}
                                  className="flex items-center justify-between py-1.5"
                                >
                                  <span className="text-[var(--sc-ink-soft)]">{spec.label}</span>
                                  <span className="text-[var(--sc-ink)] font-medium tabular-nums">
                                    {spec.val}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setRegPlanTier(plan.tier);
                                setMode('register');
                              }}
                              data-testid={`select-plan-tier-${plan.tier}`}
                              className={`inline-flex h-8.5 w-full items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                isSelected
                                  ? 'bg-[var(--sc-accent)] text-[var(--sc-accent-ink)]'
                                  : 'bg-white/[0.06] text-[var(--sc-ink)] hover:bg-white/[0.12]'
                              }`}
                            >
                              <span>Choose {plan.tier}</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Zone C: Open Hairline Bottom Summary Strip */}
            <div className="shrink-0 border-t border-white/[0.1] pt-3 grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono text-[11px]">
              <div>
                <div className="text-[var(--sc-ink)] font-semibold tabular-nums">
                  9 Global Locations
                </div>
                <div className="text-[var(--sc-ink-soft)] text-[11px]">
                  Test From Anywhere
                </div>
              </div>
              <div>
                <div className="text-[var(--sc-ink)] font-semibold tabular-nums">
                  Smart Cost Saver
                </div>
                <div className="text-[var(--sc-ink-soft)] text-[11px]">
                  $0 When Pages Match
                </div>
              </div>
              <div>
                <div className="text-[var(--sc-ink)] font-semibold tabular-nums">
                  Always-On Backup
                </div>
                <div className="text-[var(--sc-ink-soft)] text-[11px]">
                  Built-In Visual AI
                </div>
              </div>
              <div>
                <div className="text-[var(--sc-ink)] font-semibold tabular-nums">
                  Private Workspaces
                </div>
                <div className="text-[var(--sc-ink-soft)] text-[11px]">
                  Clear Usage Limits
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Columns: Single Floating Studio-Glass Auth Sheet (Zero Inner Box Cages) */}
          <div
            ref={authCardRef}
            data-testid="saas-home-auth-card"
            className="lg:col-span-5 studio-glass rounded-2xl p-6 sm:p-7 flex flex-col justify-between h-full min-h-[640px] lg:min-h-0"
          >
            {/* Auth Studio Top Header + Animated Pill Switcher */}
            <div className="shrink-0 space-y-3.5">
              <div className="flex items-center justify-between pb-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--sc-ink)]">
                    {mode === 'register'
                      ? 'Create Your Free Account'
                      : 'Sign In to Your Workspace'}
                  </h2>
                  <p className="text-xs text-[var(--sc-ink-soft)] mt-0.5">
                    {mode === 'register'
                      ? 'Set up your personal account and private team workspace.'
                      : 'Enter your username or work email to open your workspace.'}
                  </p>
                </div>
                <Lock className="h-4 w-4 text-[var(--sc-accent)] shrink-0" />
              </div>

              <div className="relative grid grid-cols-2 gap-1 rounded-lg bg-white/[0.08] p-1 border border-white/[0.1]">
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  data-testid="saas-gate-mode-register"
                  className={`relative rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'register'
                      ? 'text-[var(--sc-accent-ink)]'
                      : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)]'
                  }`}
                >
                  {mode === 'register' && (
                    <motion.span
                      layoutId="auth-mode-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-[var(--sc-accent)]"
                    />
                  )}
                  <span className="relative z-10">New Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  data-testid="saas-gate-mode-login"
                  className={`relative rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'login'
                      ? 'text-[var(--sc-accent-ink)]'
                      : 'text-[var(--sc-ink-soft)] hover:text-[var(--sc-ink)]'
                  }`}
                >
                  {mode === 'login' && (
                    <motion.span
                      layoutId="auth-mode-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-[var(--sc-accent)]"
                    />
                  )}
                  <span className="relative z-10">Sign In</span>
                </button>
              </div>
            </div>

            {mode === 'register' ? (
              <form
                onSubmit={handleRegister}
                noValidate
                data-testid="saas-gate-register-form"
                className="flex-1 flex flex-col justify-between pt-3.5 gap-3"
              >
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-medium text-[var(--sc-ink)]">
                          Username
                        </label>
                        {regUserId.trim().length >= 3 &&
                          !userIdError &&
                          regAvailability.userIdAvailable !== false && (
                            <span
                              data-testid="saas-userid-available-badge"
                              className="font-mono text-[10px] text-emerald-400"
                            >
                              ✓ Available
                            </span>
                          )}
                      </div>
                      <input
                        type="text"
                        value={regUserId}
                        onChange={(e) => {
                          setRegUserId(e.target.value);
                          setRegTouched((prev) => ({ ...prev, userId: true }));
                        }}
                        onBlur={() => setRegTouched((prev) => ({ ...prev, userId: true }))}
                        placeholder="e.g. alex-rivera"
                        data-testid="saas-reg-userid-input"
                        aria-invalid={Boolean(userIdError)}
                        className={`studio-input h-9 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                          userIdError ? 'ring-1 ring-rose-500' : ''
                        }`}
                      />
                      {userIdError && (
                        <p
                          data-testid="saas-error-userid"
                          className="mt-0.5 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                        >
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{userIdError}</span>
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => {
                          setRegName(e.target.value);
                          setRegTouched((prev) => ({ ...prev, displayName: true }));
                        }}
                        onBlur={() => setRegTouched((prev) => ({ ...prev, displayName: true }))}
                        placeholder="e.g. Alex Rivera"
                        data-testid="saas-reg-name-input"
                        aria-invalid={Boolean(nameError)}
                        className={`studio-input h-9 w-full rounded-xl px-3 text-xs text-[var(--sc-ink)] ${
                          nameError ? 'ring-1 ring-rose-500' : ''
                        }`}
                      />
                      {nameError && (
                        <p
                          data-testid="saas-error-displayName"
                          className="mt-0.5 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                        >
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{nameError}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-[var(--sc-ink)]">
                        Work Email
                      </label>
                      {regEmail.trim().length > 4 &&
                        !emailError &&
                        regAvailability.emailAvailable !== false && (
                          <span
                            data-testid="saas-email-valid-badge"
                            className="font-mono text-[10px] text-emerald-400"
                          >
                            ✓ Available
                          </span>
                        )}
                    </div>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => {
                        setRegEmail(e.target.value);
                        setRegTouched((prev) => ({ ...prev, email: true }));
                      }}
                      onBlur={() => setRegTouched((prev) => ({ ...prev, email: true }))}
                      placeholder="e.g. alex@company.com"
                      data-testid="saas-reg-email-input"
                      aria-invalid={Boolean(emailError)}
                      className={`studio-input h-9 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                        emailError ? 'ring-1 ring-rose-500' : ''
                      }`}
                    />
                    {emailError && (
                      <p
                        data-testid="saas-error-email"
                        className="mt-0.5 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">{emailError}</span>
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-8">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-medium text-[var(--sc-ink)]">
                          Team or Company Name
                        </label>
                        {regOrgName.trim().length >= 3 && (
                          <span className="font-mono text-[10px] text-[var(--sc-ink-soft)] truncate max-w-[160px]">
                            ID:{' '}
                            <strong className="text-[var(--sc-ink)]">
                              {slugifyOrgName(regOrgName)}
                            </strong>
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={regOrgName}
                        onChange={(e) => {
                          setRegOrgName(e.target.value);
                          setRegTouched((prev) => ({ ...prev, orgName: true }));
                        }}
                        onBlur={() => setRegTouched((prev) => ({ ...prev, orgName: true }))}
                        placeholder="e.g. Acme Web Team"
                        data-testid="saas-reg-org-input"
                        aria-invalid={Boolean(orgError)}
                        className={`studio-input h-9 w-full rounded-xl px-3 text-xs text-[var(--sc-ink)] ${
                          orgError ? 'ring-1 ring-rose-500' : ''
                        }`}
                      />
                      {orgError && (
                        <p
                          data-testid="saas-error-orgName"
                          className="mt-0.5 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                        >
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{orgError}</span>
                        </p>
                      )}
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                        Plan
                      </label>
                      <select
                        value={regPlanTier}
                        onChange={(e) => setRegPlanTier(e.target.value as SaaSPlanTier)}
                        data-testid="saas-reg-plan-select"
                        className="studio-input h-9 w-full rounded-xl px-2.5 text-xs font-mono text-[var(--sc-ink)]"
                      >
                        <option value="FREE">FREE ($0 · 2 sites)</option>
                        <option value="PRO">PRO ($19 · 5 sites)</option>
                        <option value="ENTERPRISE">ENTERPRISE ($49 · 15 sites)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                        Password
                      </label>
                      <input
                        type="password"
                        value={regPassword}
                        onChange={(e) => {
                          setRegPassword(e.target.value);
                          setRegTouched((prev) => ({ ...prev, password: true }));
                        }}
                        onBlur={() => setRegTouched((prev) => ({ ...prev, password: true }))}
                        placeholder="Create password"
                        data-testid="saas-reg-password-input"
                        aria-invalid={Boolean(passError)}
                        className={`studio-input h-9 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                          passError ? 'ring-1 ring-rose-500' : ''
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                        Confirm Password
                      </label>
                      <input
                        type="password"
                        value={regConfirmPassword}
                        onChange={(e) => {
                          setRegConfirmPassword(e.target.value);
                          setRegTouched((prev) => ({ ...prev, confirmPassword: true }));
                        }}
                        onBlur={() => setRegTouched((prev) => ({ ...prev, confirmPassword: true }))}
                        placeholder="Repeat password"
                        data-testid="saas-reg-confirm-input"
                        aria-invalid={Boolean(confirmError)}
                        className={`studio-input h-9 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                          confirmError ? 'ring-1 ring-rose-500' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {/* Unboxed Soft-Tinted Password Checklist + Animated 5-Segment Meter */}
                  <div
                    data-testid="saas-password-checklist"
                    className="rounded-xl bg-white/[0.035] px-3.5 py-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--sc-ink-soft)] font-medium">
                        Password checklist ({passwordStrength.score}/5)
                      </span>
                      <span
                        className={
                          passwordStrength.isValid
                            ? 'text-emerald-400 font-mono font-semibold'
                            : passwordStrength.score >= 3
                            ? 'text-amber-400 font-mono font-semibold'
                            : 'text-[var(--sc-ink-soft)] font-mono'
                        }
                      >
                        {regPassword ? passwordStrength.level : 'Required'}
                      </span>
                    </div>

                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((step) => {
                        const filled = passwordStrength.score >= step;
                        return (
                          <div
                            key={step}
                            className={`h-1 rounded-sm transition-colors ${
                              !filled
                                ? 'bg-white/[0.08]'
                                : passwordStrength.isValid
                                ? 'bg-emerald-400'
                                : passwordStrength.score >= 3
                                ? 'bg-amber-400'
                                : 'bg-rose-400'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-1 text-[11px] font-mono sm:grid-cols-3">
                      {[
                        { key: 'minLength', label: '8+ chars', ok: passwordStrength.rules.minLength },
                        {
                          key: 'hasUppercase',
                          label: 'Uppercase (A-Z)',
                          ok: passwordStrength.rules.hasUppercase,
                        },
                        {
                          key: 'hasLowercase',
                          label: 'Lowercase (a-z)',
                          ok: passwordStrength.rules.hasLowercase,
                        },
                        {
                          key: 'hasNumber',
                          label: 'Number (0-9)',
                          ok: passwordStrength.rules.hasNumber,
                        },
                        {
                          key: 'hasSpecial',
                          label: 'Symbol (!@#$)',
                          ok: passwordStrength.rules.hasSpecial,
                        },
                        {
                          key: 'match',
                          label: 'Passwords match',
                          ok: Boolean(regPassword && regConfirmPassword === regPassword),
                        },
                      ].map((rule) => (
                        <div
                          key={rule.key}
                          className={`flex items-center gap-1 ${
                            rule.ok ? 'text-emerald-400' : 'text-[var(--sc-ink-soft)]'
                          }`}
                        >
                          <span className="font-bold">{rule.ok ? '✓' : '·'}</span>
                          <span>{rule.label}</span>
                        </div>
                      ))}
                    </div>

                    {passError && (
                      <p
                        data-testid="saas-error-password"
                        className="flex items-center gap-1 text-[11px] text-rose-300 truncate"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">{passError}</span>
                      </p>
                    )}
                    {confirmError && (
                      <p
                        data-testid="saas-error-confirmPassword"
                        className="flex items-center gap-1 text-[11px] text-rose-300 truncate"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">{confirmError}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Open Hairline Plan Summary (Zero Box Cages Inside Card) */}
                <div className="flex-1 flex flex-col justify-between border-t border-white/[0.08] pt-3 font-mono text-[11px]">
                  <div className="flex items-center justify-between pb-1.5">
                    <span className="text-[var(--sc-ink)] font-semibold">
                      Included in {regPlanTier} Plan (
                      {regPlanTier === 'FREE'
                        ? '$0/mo'
                        : regPlanTier === 'PRO'
                        ? '$19/mo'
                        : '$49/mo'}
                      )
                    </span>
                    <span className="text-[var(--sc-accent)] truncate max-w-[180px]">
                      Workspace: {slugifyOrgName(regOrgName || 'my-team')}
                    </span>
                  </div>
                  <div className="flex-1 grid grid-cols-3 content-evenly gap-x-4 gap-y-2 py-1 text-[11px]">
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">Websites</div>
                      <div className="text-[var(--sc-ink)] font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE' ? '2 Sites' : regPlanTier === 'PRO' ? '5 Sites' : '15 Sites'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">Daily Checks</div>
                      <div className="text-[var(--sc-ink)] font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE'
                          ? '15 / Day'
                          : regPlanTier === 'PRO'
                          ? '100 / Day'
                          : '500 / Day'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">Visual AI</div>
                      <div className="text-[var(--sc-ink)] font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE'
                          ? '30 / Mo'
                          : regPlanTier === 'PRO'
                          ? '300 / Mo'
                          : '1,500 / Mo'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">Team Members</div>
                      <div className="text-[var(--sc-ink)] font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE' ? '1 Seat' : regPlanTier === 'PRO' ? '5 Seats' : '15 Seats'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">API Keys</div>
                      <div className="text-[var(--sc-ink)] font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE' ? '1 Key' : regPlanTier === 'PRO' ? '5 Keys' : '15 Keys'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--sc-ink-soft)]">Checks / Site</div>
                      <div className="text-emerald-400 font-semibold tabular-nums mt-0.5">
                        {regPlanTier === 'FREE' ? '5 Checks' : regPlanTier === 'PRO' ? '15 Checks' : '40 Checks'}
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="saas-reg-submit-btn"
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--sc-accent)] px-5 text-xs font-semibold text-[var(--sc-accent-ink)] hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 shadow-[0_6px_22px_-6px_rgba(56,189,248,0.5)]"
                >
                  <span>
                    {busy ? 'Setting Up Workspace…' : 'Create Account & Start'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleLogin}
                noValidate
                data-testid="saas-gate-login-form"
                className="flex-1 flex flex-col justify-between pt-3.5 gap-3"
              >
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                      Username or Work Email
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => {
                        setIdentifier(e.target.value);
                        setLoginTouched((prev) => ({ ...prev, identifier: true }));
                        setLoginServerErrors((prev) => ({
                          ...prev,
                          identifier: undefined,
                          general: undefined,
                        }));
                      }}
                      onBlur={() => setLoginTouched((prev) => ({ ...prev, identifier: true }))}
                      placeholder="Enter your username or email"
                      data-testid="saas-gate-identifier-input"
                      className={`studio-input h-9.5 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                        (loginTouched.identifier && liveLoginValidation.fieldErrors.identifier) ||
                        loginServerErrors.identifier
                          ? 'ring-1 ring-rose-500'
                          : ''
                      }`}
                    />
                    {((loginTouched.identifier && liveLoginValidation.fieldErrors.identifier) ||
                      loginServerErrors.identifier) && (
                      <p
                        data-testid="saas-login-error-identifier"
                        className="mt-1 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {loginServerErrors.identifier || liveLoginValidation.fieldErrors.identifier}
                        </span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--sc-ink)] mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setLoginTouched((prev) => ({ ...prev, password: true }));
                        setLoginServerErrors((prev) => ({
                          ...prev,
                          password: undefined,
                          general: undefined,
                        }));
                      }}
                      onBlur={() => setLoginTouched((prev) => ({ ...prev, password: true }))}
                      placeholder="Enter your password"
                      data-testid="saas-gate-password-input"
                      className={`studio-input h-9.5 w-full rounded-xl px-3 text-xs font-mono text-[var(--sc-ink)] ${
                        (loginTouched.password && liveLoginValidation.fieldErrors.password) ||
                        loginServerErrors.password
                          ? 'ring-1 ring-rose-500'
                          : ''
                      }`}
                    />
                    {((loginTouched.password && liveLoginValidation.fieldErrors.password) ||
                      loginServerErrors.password) && (
                      <p
                        data-testid="saas-login-error-password"
                        className="mt-1 flex items-center gap-1 text-[11px] text-rose-300 truncate"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {loginServerErrors.password || liveLoginValidation.fieldErrors.password}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Open Hairline Inside-Workspace Feature List (Zero Inner Card Cage) */}
                <div className="flex-1 flex flex-col justify-between border-t border-white/[0.08] pt-4">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-semibold text-[var(--sc-ink)]">
                      What’s Inside Your Workspace
                    </span>
                    <span className="font-mono text-[10px] text-[var(--sc-accent)]">
                      Private &amp; Secure
                    </span>
                  </div>
                  <div className="flex-1 flex flex-col justify-evenly divide-y divide-white/[0.07] font-mono text-[11px] my-1">
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[var(--sc-ink-soft)]">1. Private Sites</span>
                      <span className="text-[var(--sc-ink)]">Your team’s websites only</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[var(--sc-ink-soft)]">2. Visual Diffs</span>
                      <span className="text-[var(--sc-ink)]">Side-by-side screenshots</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[var(--sc-ink-soft)]">3. Cookie Checks</span>
                      <span className="text-[var(--sc-ink)]">Keep logins working</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[var(--sc-ink-soft)]">4. Usage Tracker</span>
                      <span className="text-[var(--sc-ink)]">Clear daily plan limits</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[var(--sc-ink-soft)]">5. Team Sharing</span>
                      <span className="text-emerald-400">Invite teammates anytime</span>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-white/[0.07] flex items-center justify-between text-[11px]">
                    <span className="text-[var(--sc-ink-soft)]">
                      New to Release Gate?
                    </span>
                    <button
                      type="button"
                      onClick={() => setMode('register')}
                      className="font-semibold text-[var(--sc-accent)] hover:underline cursor-pointer"
                    >
                      Create Free Account →
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="saas-gate-submit-btn"
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--sc-accent)] px-5 text-xs font-semibold text-[var(--sc-accent-ink)] hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 shadow-[0_6px_22px_-6px_rgba(56,189,248,0.5)]"
                >
                  <span>{busy ? 'Signing In…' : 'Sign In to Workspace'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
