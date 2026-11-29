import React, { useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  SaaSOrgRole,
  SaaSPlanTier,
  SaaSSessionContext,
} from '../engine/saasTenantEngine';
import type { AppConfig } from '../engine/types';
import {
  auth,
  firebaseSignOut,
  googleProvider,
  signInWithPopup,
  syncFirebaseUserAndOrg,
} from '../firebase';

export type SaaSConsoleTab = 'orgs' | 'members' | 'apikeys' | 'audit';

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
  demoPersonas: DemoPersonaSummary[];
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
      return 'border-primary/40 bg-primary/15 text-primary';
    case 'ADMIN':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400';
    case 'RELEASE_ENGINEER':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-400';
    case 'VIEWER':
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

function tierBadgeStyle(tier: SaaSPlanTier): string {
  switch (tier) {
    case 'ENTERPRISE':
      return 'border-primary/40 bg-primary/15 text-primary';
    case 'PRO':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400';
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
  demoPersonas,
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
  const [authBusy, setAuthBusy] = useState(false);

  // Register new User ID + Email + Organization state
  const [regUserId, setRegUserId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regOrgName, setRegOrgName] = useState('');
  const [regPlanTier, setRegPlanTier] = useState<SaaSPlanTier>('PRO');

  // Create Organization state
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [newOrgTier, setNewOrgTier] = useState<SaaSPlanTier>('ENTERPRISE');
  const [newOrgSsoDomain, setNewOrgSsoDomain] = useState('');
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

  if (!open) return null;

  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginIdentifier.trim()) {
      toast.error('Enter your User ID / Handle or Email address');
      return;
    }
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
    if (!regUserId.trim() || !regEmail.trim() || !regPassword) {
      toast.error('User ID, Email, and Password are required');
      return;
    }
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/register', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          userId: regUserId.trim(),
          email: regEmail.trim(),
          displayName: regName.trim() || regUserId.trim(),
          password: regPassword,
          orgName: regOrgName.trim() || `${regName.trim() || regUserId.trim()} Workspace`,
          planTier: regPlanTier,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        toast.error(data.error || 'Registration failed');
        return;
      }
      onContextUpdated(data.context, data.sessionToken || sessionToken);
      setAuthSubMode('none');
      setRegPassword('');
      toast.success(
        `Created account ${data.context.user.userId} & organization ${data.context.activeOrg.name}`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Registration request failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleQuickPersonaSwitch = async (identifier: string) => {
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/quick-switch', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          identifier,
          orgId: context.activeOrg.orgId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        toast.error(data.error || 'Quick switch failed');
        return;
      }
      onContextUpdated(data.context, data.sessionToken || sessionToken);
      toast.success(
        `Switched user to ${data.context.user.userId} (${data.context.activeRole} in ${data.context.activeOrg.name})`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Persona switch failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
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
    if (!newOrgName.trim()) {
      toast.error('Enter an organization name');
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
          ssoDomain: newOrgSsoDomain.trim() || undefined,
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
      setNewOrgSsoDomain('');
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl">
        {/* Top Header Bar: Active Identity + Active Organization + Quick Auth Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/25 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/40 bg-primary/15 font-mono text-xs font-bold text-primary">
              {context.activeOrg.slug.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-foreground truncate">
                  {context.activeOrg.name}
                </h2>
                <span
                  className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${tierBadgeStyle(
                    context.activeOrg.planTier
                  )}`}
                >
                  {context.activeOrg.planTier}
                </span>
                <span
                  className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${roleBadgeStyle(
                    context.activeRole
                  )}`}
                >
                  {context.activeRole}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground font-mono">
                <span data-testid="saas-active-user-id">
                  ID: <strong className="text-foreground">{context.user.userId}</strong> (@
                  {context.user.handle})
                </span>
                <span>·</span>
                <span data-testid="saas-active-user-email">{context.user.email}</span>
                <span>·</span>
                <span>Org ID: {context.activeOrg.orgId}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="saas-toggle-login-form"
              onClick={() =>
                setAuthSubMode((m) => (m === 'login' ? 'none' : 'login'))
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                authSubMode === 'login'
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-background text-foreground hover:bg-muted'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              Login by ID / Email
            </button>

            <button
              type="button"
              data-testid="saas-toggle-register-form"
              onClick={() =>
                setAuthSubMode((m) => (m === 'register' ? 'none' : 'register'))
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                authSubMode === 'register'
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-background text-foreground hover:bg-muted'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              New Account & Org
            </button>

            <button
              type="button"
              data-testid="saas-signout-to-gate-btn"
              onClick={async () => {
                await firebaseSignOut(auth).catch(() => null);
                onClose();
                onSignOutToLoginGate();
              }}
              title="Sign out to view the full-screen SaaS Sign-In Gate"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:text-rose-400 hover:border-rose-500/40 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close SaaS console"
              data-testid="saas-modal-close"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Quick Persona & Dual-Identifier Login Drawer (expandable or 1-click bar) */}
        <div className="border-b border-border bg-background/80 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                1-Click Persona Switch (User ID / Role):
              </span>
              {demoPersonas.map((p) => {
                const isCurrent =
                  p.userId === context.user.userId || p.email === context.user.email;
                return (
                  <button
                    key={p.userId}
                    type="button"
                    disabled={authBusy}
                    data-testid={`saas-persona-${p.handle}`}
                    onClick={() => handleQuickPersonaSwitch(p.handle)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-mono transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-primary bg-primary/15 text-primary font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/60'
                    }`}
                  >
                    <UserCheck className="h-3 w-3 shrink-0" />
                    <span>{p.handle}</span>
                    <span className="text-[10px] opacity-75">({p.role})</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              data-testid="saas-google-oauth-btn"
              className="inline-flex items-center gap-1.5 rounded border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Sync Google Identity (Firebase Auth)
            </button>
          </div>

          {authSubMode === 'login' && (
            <form
              onSubmit={handleLoginSubmit}
              data-testid="saas-inline-login-form"
              className="mt-3 grid grid-cols-1 gap-2.5 rounded-md border border-border bg-card p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  User ID / Handle OR Email Address
                </label>
                <input
                  type="text"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="satish-admin, usr-01-principal, or satishkumardhule@gmail.com"
                  data-testid="saas-login-identifier-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="AkamaiGate#2026 (or SreRelease#2026)"
                  data-testid="saas-login-password-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3 flex items-end gap-1.5">
                <button
                  type="submit"
                  disabled={authBusy}
                  data-testid="saas-login-submit-btn"
                  className="h-8 flex-1 rounded bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {authBusy ? 'Signing In…' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginIdentifier('satish-admin');
                    setLoginPassword('AkamaiGate#2026');
                  }}
                  className="h-8 rounded border border-border bg-background px-2 text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Autofill Admin User ID credentials"
                >
                  Fill Demo
                </button>
              </div>
            </form>
          )}

          {authSubMode === 'register' && (
            <form
              onSubmit={handleRegisterSubmit}
              data-testid="saas-inline-register-form"
              className="mt-3 grid grid-cols-1 gap-2.5 rounded-md border border-border bg-card p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  User ID / Handle
                </label>
                <input
                  type="text"
                  value={regUserId}
                  onChange={(e) => setRegUserId(e.target.value)}
                  placeholder="edge-lead-01"
                  data-testid="saas-reg-userid-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  Work Email
                </label>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="lead@company.com"
                  data-testid="saas-reg-email-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Min 8 chars"
                  data-testid="saas-reg-password-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  value={regOrgName}
                  onChange={(e) => setRegOrgName(e.target.value)}
                  placeholder="Acme Cloud Edge Org"
                  data-testid="saas-reg-org-input"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={authBusy}
                  data-testid="saas-reg-submit-btn"
                  className="h-8 w-full rounded bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  Create & Sign In
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Console Navigation Tabs */}
        <div className="flex items-center gap-1 border-b border-border bg-muted/20 px-4 pt-2">
          {(
            [
              {
                id: 'orgs',
                label: `1. Organizations & Workspaces (${context.organizations.length})`,
                icon: Building2,
              },
              {
                id: 'members',
                label: `2. Team Members & RBAC (${context.activeOrgMembers.length})`,
                icon: Users,
              },
              {
                id: 'apikeys',
                label: `3. Scoped Org API Keys & SSO (${context.activeOrgApiKeys.length})`,
                icon: KeyRound,
              },
              {
                id: 'audit',
                label: `4. Tenant Security Audit Log (${context.recentAuditLogs.length})`,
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
                className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Console Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {activeTab === 'orgs' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left Column: Organizations List + Create Org */}
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-muted-foreground mb-2.5">
                    Your Multi-Tenant Organizations
                  </h3>
                  <div className="space-y-2">
                    {context.organizations.map((org) => {
                      const isActive = org.orgId === context.activeOrg.orgId;
                      return (
                        <div
                          key={org.orgId}
                          data-testid={`saas-org-card-${org.orgId}`}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 transition-colors ${
                            isActive
                              ? 'border-primary bg-primary/8'
                              : 'border-border bg-background hover:border-border/80'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {org.name}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${tierBadgeStyle(
                                  org.planTier
                                )}`}
                              >
                                {org.planTier}
                              </span>
                              {org.ssoEnforced && (
                                <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                  SAML SSO: {org.ssoDomain}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] text-muted-foreground">
                              <span>Slug: {org.slug}</span>
                              <span>·</span>
                              <span>
                                Properties: {org.propertyIds.length}/{org.quotas.maxProperties}
                              </span>
                              <span>·</span>
                              <span>
                                Daily Runs: {org.quotas.runsUsedToday}/{org.quotas.maxDailyRuns}
                              </span>
                            </div>
                          </div>

                          <div>
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/15 px-2.5 py-1 font-mono text-xs font-semibold text-primary">
                                <Check className="h-3.5 w-3.5" />
                                Active Org
                              </span>
                            ) : (
                              <button
                                type="button"
                                data-testid={`saas-switch-org-${org.orgId}`}
                                onClick={() => handleSwitchOrg(org.orgId)}
                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
                              >
                                Switch to Org →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Create New Organization Form */}
                <form
                  onSubmit={handleCreateOrg}
                  data-testid="saas-create-org-form"
                  className="rounded-md border border-border bg-background p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">
                      + Provision New SaaS Organization
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      Isolated RBAC + Property Quotas
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                        Organization Name
                      </label>
                      <input
                        type="text"
                        value={newOrgName}
                        onChange={(e) => setNewOrgName(e.target.value)}
                        placeholder="e.g. FinTech Global Edge Org"
                        data-testid="saas-new-org-name"
                        className="h-8 w-full rounded border border-border bg-card px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                        Org Slug
                      </label>
                      <input
                        type="text"
                        value={newOrgSlug}
                        onChange={(e) => setNewOrgSlug(e.target.value)}
                        placeholder="fintech-edge"
                        data-testid="saas-new-org-slug"
                        className="h-8 w-full rounded border border-border bg-card px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                        Plan Tier
                      </label>
                      <select
                        value={newOrgTier}
                        onChange={(e) => setNewOrgTier(e.target.value as SaaSPlanTier)}
                        data-testid="saas-new-org-tier"
                        className="h-8 w-full rounded border border-border bg-card px-2 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="ENTERPRISE">ENTERPRISE</option>
                        <option value="PRO">PRO</option>
                        <option value="FREE">FREE</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2 flex items-end">
                      <button
                        type="submit"
                        disabled={creatingOrg}
                        data-testid="saas-create-org-submit"
                        className="inline-flex h-8 w-full items-center justify-center gap-1 rounded bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Create
                      </button>
                    </div>
                  </div>
                </form>
              </div>

              {/* Right Column: Active Org Property Isolation & Quotas */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-md border border-border bg-background p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">
                        Tenant Property Scoping
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        Assign monitored properties to{' '}
                        <span className="font-mono text-foreground">
                          {context.activeOrg.slug}
                        </span>
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scopeWorkspaceToOrg}
                        onChange={(e) => onToggleScopeWorkspaceToOrg(e.target.checked)}
                        data-testid="saas-scope-workspace-toggle"
                        className="rounded border-border"
                      />
                      Scope UI to Org ({context.activeOrg.propertyIds.length})
                    </label>
                  </div>

                  <div className="max-h-60 overflow-y-auto divide-y divide-border/50 rounded border border-border bg-card">
                    {allProperties.map((prop) => {
                      const assigned = context.activeOrg.propertyIds.includes(prop.id);
                      return (
                        <label
                          key={prop.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-muted/40 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={assigned}
                              disabled={!canManageMembers}
                              onChange={() => handleToggleOrgProperty(prop.id)}
                              data-testid={`saas-org-prop-${prop.id}`}
                            />
                            <span className="font-mono font-semibold text-foreground">
                              {prop.id}
                            </span>
                            <span className="truncate text-muted-foreground">
                              {prop.name}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {assigned ? 'ASSIGNED' : 'UNASSIGNED'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Quota & Cloud Firestore Status Card */}
                <div className="rounded-md border border-border bg-background p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-semibold uppercase tracking-wider text-muted-foreground">
                      Plan Entitlements & Cloud Sync
                    </span>
                    <span className="font-mono text-[11px] text-emerald-400">
                      ● Firestore RBAC Active
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded border border-border bg-card p-2">
                      <div className="text-[10px] font-mono uppercase text-muted-foreground">
                        Properties
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
                        {context.activeOrg.propertyIds.length} /{' '}
                        {context.activeOrg.quotas.maxProperties}
                      </div>
                    </div>
                    <div className="rounded border border-border bg-card p-2">
                      <div className="text-[10px] font-mono uppercase text-muted-foreground">
                        Daily Runs
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
                        {context.activeOrg.quotas.runsUsedToday} /{' '}
                        {context.activeOrg.quotas.maxDailyRuns}
                      </div>
                    </div>
                    <div className="rounded border border-border bg-card p-2">
                      <div className="text-[10px] font-mono uppercase text-muted-foreground">
                        AI Visual Diffs
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-foreground">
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
            <div className="space-y-4">
              {/* Invite Member Form */}
              <form
                onSubmit={handleInviteMember}
                data-testid="saas-invite-member-form"
                className="rounded-md border border-border bg-background p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">
                    Invite Team Member by User ID or Email to {context.activeOrg.name}
                  </span>
                  {!canManageMembers && (
                    <span className="text-[11px] font-mono text-amber-400">
                      Requires OWNER or ADMIN role to modify members
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      disabled={!canManageMembers || invitingMember}
                      value={inviteIdentifier}
                      onChange={(e) => setInviteIdentifier(e.target.value)}
                      placeholder="User ID (e.g. devops-02) or Email (user@org.com)"
                      data-testid="saas-invite-identifier-input"
                      className="h-8 w-full rounded border border-border bg-card px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none disabled:opacity-50"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      disabled={!canManageMembers || invitingMember}
                      value={inviteDisplayName}
                      onChange={(e) => setInviteDisplayName(e.target.value)}
                      placeholder="Display Name (optional)"
                      data-testid="saas-invite-name-input"
                      className="h-8 w-full rounded border border-border bg-card px-2.5 text-xs text-foreground focus:border-primary focus:outline-none disabled:opacity-50"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      disabled={!canManageMembers || invitingMember}
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as SaaSOrgRole)}
                      data-testid="saas-invite-role-select"
                      className="h-8 w-full rounded border border-border bg-card px-2 text-xs font-mono text-foreground focus:border-primary focus:outline-none disabled:opacity-50"
                    >
                      <option value="OWNER">OWNER (Full Billing & Admin)</option>
                      <option value="ADMIN">ADMIN (Members, Keys & Suites)</option>
                      <option value="RELEASE_ENGINEER">
                        RELEASE_ENGINEER (Run Gate & Accept Diffs)
                      </option>
                      <option value="VIEWER">VIEWER (Read-Only Auditor)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!canManageMembers || invitingMember}
                      data-testid="saas-invite-submit-btn"
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add Member
                    </button>
                  </div>
                </div>
              </form>

              {/* Members Table */}
              <div className="overflow-hidden rounded-md border border-border bg-background">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/30 font-mono text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5">User ID & Handle</th>
                      <th className="px-3.5 py-2.5">Email & Name</th>
                      <th className="px-3.5 py-2.5">RBAC Role</th>
                      <th className="px-3.5 py-2.5">Joined</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {context.activeOrgMembers.map((m) => (
                      <tr key={m.userId} data-testid={`saas-member-row-${m.userId}`}>
                        <td className="px-3.5 py-2.5 font-mono">
                          <div className="font-semibold text-foreground">{m.userId}</div>
                          <div className="text-[11px] text-muted-foreground">@{m.handle}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-foreground">{m.displayName}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {m.email}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5">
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
                              className="h-7 rounded border border-border bg-card px-2 font-mono text-xs text-foreground"
                            >
                              <option value="OWNER">OWNER</option>
                              <option value="ADMIN">ADMIN</option>
                              <option value="RELEASE_ENGINEER">RELEASE_ENGINEER</option>
                              <option value="VIEWER">VIEWER</option>
                            </select>
                          ) : (
                            <span
                              className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${roleBadgeStyle(
                                m.role
                              )}`}
                            >
                              {m.role}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-muted-foreground">
                          {new Date(m.joinedAt).toLocaleDateString()}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {canManageMembers && m.userId !== context.user.userId && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(m.userId)}
                              data-testid={`saas-remove-member-${m.userId}`}
                              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'apikeys' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateApiKey}
                data-testid="saas-create-apikey-form"
                className="rounded-md border border-border bg-background p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-mono font-semibold uppercase tracking-wider text-foreground">
                    Provision Organization-Scoped CI/CD & MCP API Key ({context.activeOrg.slug})
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    SHA-256 hashed at rest · Zero-secret logging
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    disabled={!canManageKeys || creatingKey}
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="e.g. GitHub Actions Release Gate Pipeline"
                    data-testid="saas-apikey-label-input"
                    className="h-8 flex-1 rounded border border-border bg-card px-2.5 text-xs text-foreground focus:border-primary focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!canManageKeys || creatingKey}
                    data-testid="saas-apikey-create-btn"
                    className="inline-flex h-8 items-center gap-1.5 rounded bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Generate API Key
                  </button>
                </div>

                {newlyCreatedSecretKey && (
                  <div
                    data-testid="saas-apikey-secret-banner"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-400">
                        Copy your one-time Organization API Key now (will not be shown again):
                      </div>
                      <code className="block truncate font-mono text-xs text-foreground mt-0.5">
                        {newlyCreatedSecretKey}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(newlyCreatedSecretKey);
                        toast.success('Copied organization API key to clipboard');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-card px-2.5 py-1 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Secret
                    </button>
                  </div>
                )}
              </form>

              <div className="overflow-hidden rounded-md border border-border bg-background">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/30 font-mono text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5">Key Label</th>
                      <th className="px-3.5 py-2.5">Prefix</th>
                      <th className="px-3.5 py-2.5">Scopes</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {context.activeOrgApiKeys.map((k) => (
                      <tr key={k.keyId} data-testid={`saas-apikey-row-${k.keyId}`}>
                        <td className="px-3.5 py-2.5 font-medium text-foreground">
                          {k.label}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-muted-foreground">
                          {k.prefix}…
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-muted-foreground">
                          {k.scopes.join(', ')}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px]">
                          <span
                            className={
                              k.status === 'ACTIVE'
                                ? 'text-emerald-400 font-semibold'
                                : 'text-rose-400'
                            }
                          >
                            {k.status}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {canManageKeys && k.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => handleRevokeApiKey(k.keyId)}
                              data-testid={`saas-revoke-key-${k.keyId}`}
                              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="overflow-hidden rounded-md border border-border bg-background">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/30 font-mono text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5">Timestamp</th>
                    <th className="px-3.5 py-2.5">Event</th>
                    <th className="px-3.5 py-2.5">Actor (User ID / Email)</th>
                    <th className="px-3.5 py-2.5">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {context.recentAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-3.5 py-2 text-[11px] text-muted-foreground whitespace-nowrap">
                        {new Date(log.at).toLocaleTimeString()}
                      </td>
                      <td className="px-3.5 py-2 text-[11px] font-semibold text-primary">
                        {log.action}
                      </td>
                      <td className="px-3.5 py-2 text-[11px] text-foreground">
                        {log.actorUserId} ({log.actorEmail})
                      </td>
                      <td className="px-3.5 py-2 text-xs font-sans text-muted-foreground">
                        {log.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export interface SaaSLoginGateViewProps {
  context: SaaSSessionContext;
  demoPersonas: DemoPersonaSummary[];
  onAuthenticated: (nextContext: SaaSSessionContext, token: string | null) => void;
}

export const SaaSLoginGateView: React.FC<SaaSLoginGateViewProps> = ({
  context,
  demoPersonas,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('satish-admin');
  const [password, setPassword] = useState('AkamaiGate#2026');
  const [regUserId, setRegUserId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regOrgName, setRegOrgName] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState(context.activeOrg.orgId);
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      toast.error('Enter your User ID / Handle or Email address');
      return;
    }
    setBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          preferredOrgId: selectedOrgId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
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
    if (!regUserId.trim() || !regEmail.trim() || !regPassword) {
      toast.error('User ID, Email, and Password are required');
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
          displayName: regName.trim() || regUserId.trim(),
          password: regPassword,
          orgName: regOrgName.trim() || `${regUserId.trim()} Edge Org`,
          planTier: 'PRO',
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.authenticated || !data.context) {
        toast.error(data.error || 'Account registration failed');
        return;
      }
      onAuthenticated(data.context, data.sessionToken || null);
      toast.success(
        `Welcome ${data.context.user.userId}! Organization ${data.context.activeOrg.name} ready.`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickPersona = async (personaHandle: string) => {
    setBusy(true);
    try {
      const resp = await fetch('/api/v1/saas/auth/quick-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: personaHandle,
          orgId: selectedOrgId,
        }),
      });
      const data = await resp.json();
      if (data.authenticated && data.context) {
        onAuthenticated(data.context, data.sessionToken || null);
        toast.success(`Signed in as ${data.context.user.userId} (${data.context.activeRole})`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="saas-fullscreen-login-gate"
      className="flex min-h-screen w-full items-center justify-center bg-background p-4 text-foreground"
    >
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-2xl space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded border border-primary/40 bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
              <Lock className="h-3 w-3" />
              Multi-Tenant SaaS Identity Gate
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              PBKDF2 + Firestore RBAC
            </span>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Synthetic Release Gate Cloud
          </h1>
          <p className="text-xs text-muted-foreground">
            Sign in with your <strong>User ID / Handle</strong> or{' '}
            <strong>Work Email</strong> and select your target Organization.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => setMode('login')}
            data-testid="saas-gate-mode-login"
            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Sign In (User ID / Email)
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            data-testid="saas-gate-mode-register"
            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'register'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Create Account & Org
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                User ID / Handle OR Email Address
              </label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="satish-admin, usr-01-principal, or satishkumardhule@gmail.com"
                data-testid="saas-gate-identifier-input"
                className="h-9 w-full rounded border border-border bg-background px-3 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                data-testid="saas-gate-password-input"
                className="h-9 w-full rounded border border-border bg-background px-3 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                Target Organization Workspace
              </label>
              <select
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                data-testid="saas-gate-org-select"
                className="h-9 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
              >
                {context.organizations.map((org) => (
                  <option key={org.orgId} value={org.orgId}>
                    {org.name} ({org.planTier} · {org.propertyIds.length} properties)
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={busy}
              data-testid="saas-gate-submit-btn"
              className="h-9 w-full rounded bg-primary text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Authenticating…' : 'Sign In to Organization Workspace →'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  User ID / Handle
                </label>
                <input
                  type="text"
                  value={regUserId}
                  onChange={(e) => setRegUserId(e.target.value)}
                  placeholder="edge-architect"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground"
                />
              </div>
              <div>
                <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs text-foreground"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                Work Email
              </label>
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="alex@enterprise.io"
                className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                Organization Name
              </label>
              <input
                type="text"
                value={regOrgName}
                onChange={(e) => setRegOrgName(e.target.value)}
                placeholder="Enterprise Global Edge Org"
                className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase text-muted-foreground mb-1">
                Password
              </label>
              <input
                type="password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="h-8 w-full rounded border border-border bg-background px-2.5 text-xs font-mono text-foreground"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="h-9 w-full rounded bg-primary text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Creating Workspace…' : 'Create Account & Organization →'}
            </button>
          </form>
        )}

        <div className="border-t border-border pt-3.5 space-y-2">
          <div className="text-[11px] font-mono uppercase text-muted-foreground">
            Instant Demo Personas (1-Click Sign In by User ID):
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {demoPersonas.map((p) => (
              <button
                key={p.userId}
                type="button"
                disabled={busy}
                data-testid={`saas-gate-persona-${p.handle}`}
                onClick={() => handleQuickPersona(p.handle)}
                className="flex items-center justify-between rounded border border-border bg-background px-3 py-1.5 text-left text-xs hover:border-primary/50 hover:bg-muted/60 transition-colors cursor-pointer"
              >
                <div className="font-mono">
                  <span className="font-semibold text-foreground">{p.handle}</span>{' '}
                  <span className="text-muted-foreground">({p.email})</span>
                </div>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${roleBadgeStyle(
                    p.role
                  )}`}
                >
                  {p.role}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
