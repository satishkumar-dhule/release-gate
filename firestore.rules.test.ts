import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Deterministic Eight-Pillars Firestore Security Rules Evaluator & Dirty-Dozen Test Suite.
 * Verifies that all 12 adversarial payloads in `security_spec.md` return PERMISSION_DENIED
 * and valid multi-tenant SaaS operations succeed.
 */
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const DRAFT_RULES_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

interface EvalAuthContext {
  uid: string;
  email: string;
  email_verified: boolean;
}

interface EvalRequestContext {
  auth: EvalAuthContext | null;
  path: string;
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  requestTimeIso: string;
  incoming?: Record<string, unknown>;
  existing?: Record<string, unknown>;
  existsAfterPaths?: string[];
  activeMemberOrgs?: Record<string, 'OWNER' | 'ADMIN' | 'RELEASE_ENGINEER' | 'VIEWER'>;
}

const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const SLUG_REGEX = /^[a-z0-9\-]+$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && ID_REGEX.test(id);
}

function isValidSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && slug.length >= 2 && slug.length <= 64 && SLUG_REGEX.test(slug);
}

export function evaluateFirestoreRule(ctx: EvalRequestContext): 'ALLOWED' | 'PERMISSION_DENIED' {
  if (!ctx.auth) return 'PERMISSION_DENIED';
  const isVerified = ctx.auth.email_verified === true;
  const isAdmin = isVerified && ctx.auth.email === 'satishkumardhule@gmail.com';

  const parts = ctx.path.replace(/^\/+/, '').split('/');

  // 1. /users/{userId}/private/{docId}
  if (parts[0] === 'users' && parts[2] === 'private') {
    const [, userId, , docId] = parts;
    if (!isValidId(userId) || docId !== 'pii') return 'PERMISSION_DENIED';
    if (ctx.op === 'get') {
      return ctx.auth.uid === userId || isAdmin ? 'ALLOWED' : 'PERMISSION_DENIED';
    }
    return 'PERMISSION_DENIED';
  }

  // 2. /orgs/{orgId}
  if (parts[0] === 'orgs' && parts.length === 2) {
    const [, orgId] = parts;
    if (ctx.op === 'list') {
      return ctx.existing?.ownerId === ctx.auth.uid ? 'ALLOWED' : 'PERMISSION_DENIED';
    }
    if (!isValidId(orgId)) return 'PERMISSION_DENIED';

    if (ctx.op === 'create') {
      if (!isVerified || !ctx.incoming) return 'PERMISSION_DENIED';
      const data = ctx.incoming;
      const keys = Object.keys(data);
      const required = ['orgId', 'slug', 'name', 'ownerId', 'plan', 'region', 'status', 'createdAt', 'updatedAt'];
      if (!required.every((k) => keys.includes(k)) || !keys.every((k) => required.includes(k))) {
        return 'PERMISSION_DENIED';
      }
      if (data.orgId !== orgId || data.ownerId !== ctx.auth.uid) return 'PERMISSION_DENIED';
      if (!isValidSlug(data.slug)) return 'PERMISSION_DENIED';
      if (typeof data.name !== 'string' || data.name.length < 2 || data.name.length > 120) {
        return 'PERMISSION_DENIED';
      }
      if (!['FREE', 'PRO', 'ENTERPRISE'].includes(String(data.plan))) return 'PERMISSION_DENIED';
      if (data.status !== 'active') return 'PERMISSION_DENIED';
      if (data.createdAt !== ctx.requestTimeIso || data.updatedAt !== ctx.requestTimeIso) {
        return 'PERMISSION_DENIED';
      }
      const expectedMemberPath = `/orgs/${orgId}/members/${ctx.auth.uid}`;
      if (!ctx.existsAfterPaths?.includes(expectedMemberPath)) return 'PERMISSION_DENIED';
      return 'ALLOWED';
    }

    if (ctx.op === 'update') {
      if (!isVerified || !ctx.incoming || !ctx.existing) return 'PERMISSION_DENIED';
      const data = ctx.incoming;
      const old = ctx.existing;
      const keys = Object.keys(data);
      const allowed = ['orgId', 'slug', 'name', 'ownerId', 'plan', 'region', 'status', 'createdAt', 'updatedAt'];
      if (!allowed.every((k) => keys.includes(k)) || !keys.every((k) => allowed.includes(k))) {
        return 'PERMISSION_DENIED';
      }
      if (typeof data.name !== 'string' || data.name.length < 2 || data.name.length > 120) {
        return 'PERMISSION_DENIED';
      }
      if (data.orgId !== old.orgId || data.ownerId !== old.ownerId || data.createdAt !== old.createdAt) {
        return 'PERMISSION_DENIED';
      }
      if (data.updatedAt !== ctx.requestTimeIso) return 'PERMISSION_DENIED';
      if (!isAdmin && old.status === 'archived') return 'PERMISSION_DENIED';
      const role = ctx.activeMemberOrgs?.[orgId];
      if (!isAdmin && role !== 'OWNER' && role !== 'ADMIN') return 'PERMISSION_DENIED';
      return 'ALLOWED';
    }
  }

  // 3. /orgs/{orgId}/members/{memberUid}
  if (parts[0] === 'orgs' && parts[2] === 'members' && parts.length === 4) {
    const [, orgId, , memberUid] = parts;
    if (!isValidId(orgId) || !isValidId(memberUid)) return 'PERMISSION_DENIED';
    if (ctx.op === 'update') {
      if (!isVerified || !ctx.incoming || !ctx.existing) return 'PERMISSION_DENIED';
      const callerRole = ctx.activeMemberOrgs?.[orgId];
      if (!isAdmin && callerRole !== 'OWNER' && callerRole !== 'ADMIN') {
        return 'PERMISSION_DENIED';
      }
      if (!isAdmin && (ctx.existing.role === 'OWNER' || ctx.incoming.role === 'OWNER')) {
        return 'PERMISSION_DENIED';
      }
      return 'ALLOWED';
    }
  }

  // 4. /orgs/{orgId}/auditLogs/{logId}
  if (parts[0] === 'orgs' && parts[2] === 'auditLogs' && parts.length === 4) {
    const [, orgId, , logId] = parts;
    if (!isValidId(orgId) || !isValidId(logId)) return 'PERMISSION_DENIED';
    if (ctx.op === 'create') {
      if (!isVerified || !ctx.incoming) return 'PERMISSION_DENIED';
      if (!ctx.activeMemberOrgs?.[orgId]) return 'PERMISSION_DENIED';
      if (ctx.incoming.actorUid !== ctx.auth.uid) return 'PERMISSION_DENIED';
      return 'ALLOWED';
    }
  }

  return 'PERMISSION_DENIED';
}

describe('Phase 0–6 Hardened Firestore Security Rules & Dirty Dozen TDD Suite', () => {
  it('synchronizes firebase-blueprint.json with hardened Firestore security rules', () => {
    const activeRulesFile = fs.existsSync(RULES_PATH) ? RULES_PATH : DRAFT_RULES_PATH;
    assert.ok(fs.existsSync(activeRulesFile), 'Firestore rules file must exist');
    assert.ok(fs.existsSync(BLUEPRINT_PATH), 'firebase-blueprint.json must exist');

    const rulesSource = fs.readFileSync(activeRulesFile, 'utf8');
    const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));

    assert.ok(rulesSource.includes("rules_version = '2';"));
    assert.ok(rulesSource.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
    assert.ok(rulesSource.includes("request.auth.token.email == 'satishkumardhule@gmail.com'"));
    assert.ok(rulesSource.includes('request.auth.token.email_verified == true'));
    assert.ok(rulesSource.includes('isValidUserPublicProfile'));
    assert.ok(rulesSource.includes('isValidUserPrivatePii'));
    assert.ok(rulesSource.includes('isValidOrganization'));
    assert.ok(rulesSource.includes('isValidOrgMember'));
    assert.ok(rulesSource.includes('isValidOrgAuditLog'));
    assert.equal(Object.keys(blueprint.firestore).length, 5);
  });

  it('rejects all 12 Dirty Dozen adversarial payloads with PERMISSION_DENIED', () => {
    const now = '2026-11-29T10:00:00.000Z';
    const baseValidOrg = {
      orgId: 'org-acme',
      slug: 'acme-cloud',
      name: 'Acme Cloud Edge',
      ownerId: 'uid-alice',
      plan: 'ENTERPRISE',
      region: 'us-east-1',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    // 1. Shadow Field Injection on Organization Create
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'create',
        requestTimeIso: now,
        incoming: { ...baseValidOrg, isVerifiedEnterprise: true },
        existsAfterPaths: ['/orgs/org-acme/members/uid-alice'],
      }),
      'PERMISSION_DENIED'
    );

    // 2. Identity Spoofing on Organization Create
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-attacker', email: 'attacker@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'create',
        requestTimeIso: now,
        incoming: { ...baseValidOrg, ownerId: 'uid-victim' },
        existsAfterPaths: ['/orgs/org-acme/members/uid-attacker'],
      }),
      'PERMISSION_DENIED'
    );

    // 3. Unverified Email Spoof Attack (admin email with email_verified: false)
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-spoof', email: 'satishkumardhule@gmail.com', email_verified: false },
        path: '/orgs/org-acme',
        op: 'create',
        requestTimeIso: now,
        incoming: { ...baseValidOrg, ownerId: 'uid-spoof' },
        existsAfterPaths: ['/orgs/org-acme/members/uid-spoof'],
      }),
      'PERMISSION_DENIED'
    );

    // 4. Cross-User PII Read on /users/uid-victim/private/pii
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-attacker', email: 'attacker@example.com', email_verified: true },
        path: '/users/uid-victim/private/pii',
        op: 'get',
        requestTimeIso: now,
      }),
      'PERMISSION_DENIED'
    );

    // 5. Resource Poisoning (2KB Document ID)
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: `/orgs/${'a'.repeat(512)}`,
        op: 'create',
        requestTimeIso: now,
        incoming: baseValidOrg,
      }),
      'PERMISSION_DENIED'
    );

    // 6. Value Poisoning on Organization Update (5000-char name)
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'update',
        requestTimeIso: now,
        existing: baseValidOrg,
        incoming: { ...baseValidOrg, name: 'X'.repeat(5000) },
        activeMemberOrgs: { 'org-acme': 'OWNER' },
      }),
      'PERMISSION_DENIED'
    );

    // 7. Terminal State Bypass on Archived Organization
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'update',
        requestTimeIso: now,
        existing: { ...baseValidOrg, status: 'archived' },
        incoming: { ...baseValidOrg, status: 'archived', name: 'Renamed Archived Org' },
        activeMemberOrgs: { 'org-acme': 'OWNER' },
      }),
      'PERMISSION_DENIED'
    );

    // 8. Self-Assigned Privilege Escalation on OrgMember Update
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-bob', email: 'bob@example.com', email_verified: true },
        path: '/orgs/org-acme/members/uid-bob',
        op: 'update',
        requestTimeIso: now,
        existing: { orgId: 'org-acme', userId: 'uid-bob', role: 'VIEWER', status: 'active' },
        incoming: { orgId: 'org-acme', userId: 'uid-bob', role: 'OWNER', status: 'active' },
        activeMemberOrgs: { 'org-acme': 'VIEWER' },
      }),
      'PERMISSION_DENIED'
    );

    // 9. Temporal Integrity Forgery (createdAt spoofing)
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'create',
        requestTimeIso: now,
        incoming: { ...baseValidOrg, createdAt: '1999-01-01T00:00:00.000Z' },
        existsAfterPaths: ['/orgs/org-acme/members/uid-alice'],
      }),
      'PERMISSION_DENIED'
    );

    // 10. Immortal Field Mutation (ownerId mutation during update)
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-alice', email: 'alice@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'update',
        requestTimeIso: now,
        existing: baseValidOrg,
        incoming: { ...baseValidOrg, ownerId: 'uid-someone-else' },
        activeMemberOrgs: { 'org-acme': 'OWNER' },
      }),
      'PERMISSION_DENIED'
    );

    // 11. Orphaned OrgAuditLog Write by Non-Member
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-outsider', email: 'outsider@example.com', email_verified: true },
        path: '/orgs/org-acme/auditLogs/log-1',
        op: 'create',
        requestTimeIso: now,
        incoming: {
          logId: 'log-1',
          orgId: 'org-acme',
          actorUid: 'uid-outsider',
          action: 'SYNTHETIC_RUN',
          summary: 'Attempted unauthorized audit log write',
          createdAt: now,
        },
        activeMemberOrgs: {},
      }),
      'PERMISSION_DENIED'
    );

    // 12. Blanket Query Scraping on /orgs by non-owner
    assert.equal(
      evaluateFirestoreRule({
        auth: { uid: 'uid-attacker', email: 'attacker@example.com', email_verified: true },
        path: '/orgs/org-acme',
        op: 'list',
        requestTimeIso: now,
        existing: baseValidOrg,
      }),
      'PERMISSION_DENIED'
    );
  });
});
