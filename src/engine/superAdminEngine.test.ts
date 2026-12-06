import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SuperAdminControlPlaneManager,
  aggregateRumMetrics,
  classifyWebVitalRating,
  computeApdexScore,
  computePercentiles,
  createSeedRumSamples,
  createSeedVerboseLogs,
  formatVerboseLogsAsNdjson,
  isSuperAdminPath,
  queryVerboseLogs,
} from './superAdminEngine';

test('isSuperAdminPath distinguishes /super-admin and /admin from normal customer routes', () => {
  assert.equal(isSuperAdminPath('/super-admin'), true);
  assert.equal(isSuperAdminPath('/super-admin/orgs'), true);
  assert.equal(isSuperAdminPath('/admin'), true);
  assert.equal(isSuperAdminPath('/', '#/super-admin'), true);

  assert.equal(isSuperAdminPath('/'), false);
  assert.equal(isSuperAdminPath('/sites'), false);
  assert.equal(isSuperAdminPath('/compare'), false);
});

test('computePercentiles and classifyWebVitalRating calculate exact Google Web Vitals ratings', () => {
  const stats = computePercentiles([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
  assert.equal(stats.count, 10);
  assert.equal(stats.p50, 500);
  assert.equal(stats.p75, 800);
  assert.equal(stats.p95, 1000);
  assert.equal(stats.avg, 550);

  assert.equal(classifyWebVitalRating('lcp', 1800), 'GOOD');
  assert.equal(classifyWebVitalRating('lcp', 3200), 'NEEDS_IMPROVEMENT');
  assert.equal(classifyWebVitalRating('lcp', 4500), 'POOR');

  assert.equal(classifyWebVitalRating('inp', 120), 'GOOD');
  assert.equal(classifyWebVitalRating('inp', 300), 'NEEDS_IMPROVEMENT');
  assert.equal(classifyWebVitalRating('inp', 600), 'POOR');

  assert.equal(classifyWebVitalRating('cls', 0.04), 'GOOD');
  assert.equal(classifyWebVitalRating('cls', 0.18), 'NEEDS_IMPROVEMENT');
  assert.equal(classifyWebVitalRating('cls', 0.35), 'POOR');
});

test('computeApdexScore and aggregateRumMetrics produce complete ECharts time-series and route breakdowns', () => {
  const apdex = computeApdexScore([200, 300, 400, 900], 450);
  assert.equal(apdex, 0.875);

  const samples = createSeedRumSamples();
  const agg = aggregateRumMetrics(samples);

  assert.equal(agg.totalSamples, 24);
  assert.ok(agg.uniqueSessions >= 5);
  assert.ok(agg.uniqueOrgs >= 3);
  assert.equal(agg.vitals.lcp.rating, 'GOOD');
  assert.equal(agg.vitals.inp.rating, 'GOOD');
  assert.equal(agg.vitals.cls.rating, 'GOOD');
  assert.ok(agg.timeSeries.length >= 4);
  assert.ok(agg.routeBreakdown.length === 5);
  assert.ok(agg.popBreakdown.length >= 6);
});

test('queryVerboseLogs filters by level, subsystem, orgId, and free-text search and exports NDJSON', () => {
  const logs = createSeedVerboseLogs();
  const vlmLogs = queryVerboseLogs(logs, { subsystem: 'VLM-JUDGE' });
  assert.equal(vlmLogs.length, 2);

  const warnLogs = queryVerboseLogs(logs, { level: 'WARN' });
  assert.equal(warnLogs.length, 1);
  assert.equal(warnLogs[0].subsystem, 'VLM-JUDGE');

  const searchLogs = queryVerboseLogs(logs, { search: 'short-circuit' });
  assert.equal(searchLogs.length, 1);

  const ndjson = formatVerboseLogsAsNdjson(searchLogs);
  const parsed = JSON.parse(ndjson);
  assert.equal(parsed.subsystem, 'VLM-JUDGE');
});

test('SuperAdminControlPlaneManager enforces first-run scrypt claim, env secret precedence, and HMAC Bearer tokens', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sadm-test-'));
  const claimFile = path.join(tmpDir, 'super-admin-claim.json');

  const prevUser = process.env.SAAS_ADMIN_USERNAME;
  const prevPass = process.env.SAAS_ADMIN_PASSWORD;
  const prevCode = process.env.SAAS_ADMIN_PASSCODE;

  try {
    delete process.env.SAAS_ADMIN_USERNAME;
    delete process.env.SAAS_ADMIN_PASSWORD;
    delete process.env.SAAS_ADMIN_PASSCODE;

    const mgr = new SuperAdminControlPlaneManager({
      claimFilePath: claimFile,
      signingSecret: 'super-secret-hmac-key-for-unit-tests-2026',
    });

    // 1. Initially unclaimed when env secrets are unset
    const posture1 = mgr.getAuthPosture();
    assert.equal(posture1.requiresFirstRunClaim, true);
    assert.equal(posture1.authSource, 'unclaimed-first-run');

    // 2. Claim first-run credentials
    const claimRes = mgr.claimFirstRunCredentials({
      username: 'root-operator',
      password: 'UltraSecret#2026!',
    });
    assert.equal(claimRes.ok, true);
    assert.ok(claimRes.token?.startsWith('sadm_'));

    // 3. Second claim attempt is locked
    const secondClaim = mgr.claimFirstRunCredentials({
      username: 'attacker',
      password: 'AttackerPassword#1',
    });
    assert.equal(secondClaim.ok, false);

    // 4. Verify login against claimed scrypt credentials
    const badLogin = mgr.authenticate({
      username: 'root-operator',
      password: 'WrongPassword',
    });
    assert.equal(badLogin.authenticated, false);

    const goodLogin = mgr.authenticate({
      username: 'root-operator',
      password: 'UltraSecret#2026!',
    });
    assert.equal(goodLogin.authenticated, true);
    assert.equal(goodLogin.authSource, 'claimed-scrypt-store');

    const tokenCheck = mgr.verifyBearerToken(goodLogin.token);
    assert.equal(tokenCheck.valid, true);
    assert.equal(tokenCheck.username, 'root-operator');

    // 5. Environment secrets ALWAYS override claimed credentials when configured
    process.env.SAAS_ADMIN_USERNAME = 'env-superadmin';
    process.env.SAAS_ADMIN_PASSWORD = 'EnvSecretPassword!99';

    const postureEnv = mgr.getAuthPosture();
    assert.equal(postureEnv.configuredViaEnv, true);
    assert.equal(postureEnv.authSource, 'env-secrets');

    const envLogin = mgr.authenticate({
      username: 'env-superadmin',
      password: 'EnvSecretPassword!99',
    });
    assert.equal(envLogin.authenticated, true);
    assert.equal(envLogin.authSource, 'env-secrets');

    // Revoking token invalidates it immediately
    mgr.revokeBearerToken(envLogin.token);
    assert.equal(mgr.verifyBearerToken(envLogin.token).valid, false);
  } finally {
    if (prevUser !== undefined) process.env.SAAS_ADMIN_USERNAME = prevUser;
    else delete process.env.SAAS_ADMIN_USERNAME;
    if (prevPass !== undefined) process.env.SAAS_ADMIN_PASSWORD = prevPass;
    else delete process.env.SAAS_ADMIN_PASSWORD;
    if (prevCode !== undefined) process.env.SAAS_ADMIN_PASSCODE = prevCode;
    else delete process.env.SAAS_ADMIN_PASSCODE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Super-Admin org provisioning creates unallocated orgs (invisible to existing users) until explicitly allocated, cloned, or transferred', async () => {
  const { SaaSTenantManager } = await import('./saasTenantEngine');
  const { OrgNamespaceManager } = await import('./orgNamespaceEngine');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sadm-tenant-iso-'));
  try {
    const tenantMgr = new SaaSTenantManager(path.join(tmpDir, 'saas-tenants.json'));
    const nsMgr = new OrgNamespaceManager(path.join(tmpDir, 'org-namespaces'));

    // Register a second customer user (Alice) with her own self-service org
    const aliceReg = tenantMgr.registerAccountAndOrg({
      userId: 'alice-sre',
      email: 'alice@enterprise.io',
      displayName: 'Alice Rivera',
      password: 'AlicePassword!2026',
      confirmPassword: 'AlicePassword!2026',
      orgName: 'Alice Cloud Ops',
      planTier: 'PRO',
    });
    assert.equal(aliceReg.authenticated, true);
    const aliceUserId = aliceReg.context!.user.userId;

    // 1. Super-Admin creates a new organization WITHOUT assigning it to any user
    const unallocatedOrg = tenantMgr.createOrganizationByAdmin({
      name: 'SuperAdmin Staging Holding Pool',
      planTier: 'ENTERPRISE',
    });
    assert.equal(unallocatedOrg.ownerId, 'unassigned');
    assert.equal(tenantMgr.getOrgMembersByAdmin(unallocatedOrg.orgId).length, 0);

    // Verify NEITHER usr-01-principal NOR Alice sees the unallocated org in their session context!
    const principalCtxBefore = tenantMgr.buildSessionContext('usr-01-principal');
    const aliceCtxBefore = tenantMgr.buildSessionContext(aliceUserId);
    assert.equal(
      principalCtxBefore.organizations.some((o) => o.orgId === unallocatedOrg.orgId),
      false,
      'Principal user must NOT automatically see Super-Admin unallocated org'
    );
    assert.equal(
      aliceCtxBefore.organizations.some((o) => o.orgId === unallocatedOrg.orgId),
      false,
      'Alice must NOT automatically see Super-Admin unallocated org'
    );
    assert.equal(tenantMgr.isUserMemberOfOrg('usr-01-principal', unallocatedOrg.orgId), false);
    assert.equal(tenantMgr.isUserMemberOfOrg(aliceUserId, unallocatedOrg.orgId), false);

    // 2. Super-Admin allocates the unallocated org to Alice
    const allocRes = tenantMgr.allocateUserToOrgByAdmin({
      orgId: unallocatedOrg.orgId,
      userIdOrEmail: aliceUserId,
      role: 'OWNER',
    });
    assert.equal(allocRes.org.ownerId, aliceUserId);
    assert.equal(allocRes.member.role, 'OWNER');

    // Now Alice sees the allocated org, while usr-01-principal STILL does not see it!
    const aliceCtxAfterAlloc = tenantMgr.buildSessionContext(aliceUserId);
    const principalCtxAfterAlloc = tenantMgr.buildSessionContext('usr-01-principal');
    assert.equal(
      aliceCtxAfterAlloc.organizations.some((o) => o.orgId === unallocatedOrg.orgId),
      true,
      'Alice must see the org after Super-Admin allocates her to it'
    );
    assert.equal(
      principalCtxAfterAlloc.organizations.some((o) => o.orgId === unallocatedOrg.orgId),
      false,
      'Principal user must still NOT see an org allocated only to Alice'
    );

    // 3. Super-Admin transfers ownership of the org from Alice to usr-01-principal with REMOVE_ACCESS
    const transferredOrg = tenantMgr.transferOrgOwnershipByAdmin({
      orgId: unallocatedOrg.orgId,
      targetUserIdOrEmail: 'usr-01-principal',
      previousOwnerDisposition: 'REMOVE_ACCESS',
    });
    assert.equal(transferredOrg.ownerId, 'usr-01-principal');
    assert.equal(tenantMgr.isUserMemberOfOrg(aliceUserId, unallocatedOrg.orgId), false);
    assert.equal(tenantMgr.isUserMemberOfOrg('usr-01-principal', unallocatedOrg.orgId), true);

    // 4. Super-Admin clones the organization in UNASSIGNED mode (default) and SPECIFIC_USER mode
    nsMgr.ensureOrgNamespace({
      orgId: unallocatedOrg.orgId,
      orgSlug: unallocatedOrg.slug,
      orgName: unallocatedOrg.name,
      planTier: unallocatedOrg.planTier,
    });
    const clonedUnassigned = tenantMgr.cloneOrganizationByAdmin({
      sourceOrgId: unallocatedOrg.orgId,
      newName: 'Cloned Unassigned Org',
      allocationMode: 'UNASSIGNED',
    });
    assert.equal(clonedUnassigned.ownerId, 'unassigned');
    assert.equal(tenantMgr.getOrgMembersByAdmin(clonedUnassigned.orgId).length, 0);

    const clonedForAlice = tenantMgr.cloneOrganizationByAdmin({
      sourceOrgId: unallocatedOrg.orgId,
      newName: 'Cloned Alice Dedicated Org',
      newPlanTier: 'PRO',
      allocationMode: 'SPECIFIC_USER',
      targetOwnerUserId: aliceUserId,
    });
    const clonedNs = nsMgr.cloneOrgNamespaceByAdmin({
      sourceOrgId: unallocatedOrg.orgId,
      targetOrgId: clonedForAlice.orgId,
      targetOrgSlug: clonedForAlice.slug,
      targetOrgName: clonedForAlice.name,
      targetPlanTier: clonedForAlice.planTier,
    });
    assert.equal(clonedForAlice.ownerId, aliceUserId);
    assert.equal(clonedNs.orgId, clonedForAlice.orgId);
    assert.equal(tenantMgr.isUserMemberOfOrg(aliceUserId, clonedForAlice.orgId), true);
    assert.equal(tenantMgr.isUserMemberOfOrg('usr-01-principal', clonedForAlice.orgId), false);

    // 5. Extrapolated isolation check: new Google OAuth user gets an isolated org, NOT org-global-edge
    const googleRes = tenantMgr.loginOrSyncGoogleUser({
      uid: 'google-uid-999',
      email: 'ext-contractor@gmail.com',
      displayName: 'External Contractor',
    });
    assert.equal(googleRes.authenticated, true);
    assert.notEqual(googleRes.context.activeOrg.orgId, 'org-global-edge');
    assert.equal(
      tenantMgr.isUserMemberOfOrg(googleRes.context.user.userId, 'org-global-edge'),
      false,
      'Google OAuth user must NOT be auto-added to org-global-edge'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Super-Admin God Mode sees all orgs (including unallocated orgs) in usual UI while regular users never receive quota-reset or plan-override permissions', async () => {
  const { SaaSTenantManager, getRolePermissions } = await import('./saasTenantEngine');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sadm-godmode-'));
  try {
    const tenantMgr = new SaaSTenantManager(path.join(tmpDir, 'saas-tenants.json'));

    // 1. Regular user roles NEVER receive Super-Admin God Mode or quota reset permissions
    for (const role of ['OWNER', 'ADMIN', 'RELEASE_ENGINEER', 'VIEWER'] as const) {
      const perms = getRolePermissions(role, false);
      assert.equal(perms.includes('superadmin:god_mode'), false);
      assert.equal(perms.includes('superadmin:reset_quotas'), false);
      assert.equal(perms.includes('superadmin:change_plan_tier'), false);
    }

    // 2. Super-Admin God Mode receives full superadmin:* permissions
    const godPerms = getRolePermissions('OWNER', true);
    assert.equal(godPerms.includes('superadmin:god_mode'), true);
    assert.equal(godPerms.includes('superadmin:reset_quotas'), true);
    assert.equal(godPerms.includes('superadmin:change_plan_tier'), true);

    // 3. Create an unallocated org (0 members) and a separate user org
    const unassignedOrg = tenantMgr.createOrganizationByAdmin({
      name: 'Unassigned Holding Vault',
      planTier: 'ENTERPRISE',
    });
    const bobReg = tenantMgr.registerAccountAndOrg({
      userId: 'bob-devops',
      email: 'bob@devops.io',
      displayName: 'Bob DevOps',
      password: 'BobPassword!2026',
      confirmPassword: 'BobPassword!2026',
      orgName: 'Bob Private Cloud',
      planTier: 'FREE',
    });
    assert.equal(bobReg.authenticated, true);
    assert.equal(bobReg.context!.isSuperAdminGodMode, false);
    assert.equal(
      bobReg.context!.permissions.includes('superadmin:reset_quotas'),
      false,
      'Regular OWNER must not have superadmin:reset_quotas permission'
    );
    assert.equal(
      bobReg.context!.organizations.some((o) => o.orgId === unassignedOrg.orgId),
      false,
      'Regular user must not see unassigned org'
    );

    // 4. Super-Admin logs into usual UI in God Mode
    const godLogin = tenantMgr.loginAsSuperAdminGodMode({
      username: 'superadmin',
    });
    assert.equal(godLogin.authenticated, true);
    assert.equal(tenantMgr.isSuperAdminGodModeToken(godLogin.sessionToken), true);
    assert.equal(godLogin.context.isSuperAdminGodMode, true);
    assert.equal(godLogin.context.permissions.includes('superadmin:god_mode'), true);
    assert.equal(godLogin.context.permissions.includes('superadmin:reset_quotas'), true);

    const allOrgsInPlatform = tenantMgr.listAllOrganizations();
    assert.equal(
      godLogin.context.organizations.length,
      allOrgsInPlatform.length,
      'Super-Admin in God Mode must see ALL organizations in the platform'
    );
    assert.equal(
      godLogin.context.organizations.some((o) => o.orgId === unassignedOrg.orgId),
      true,
      'Super-Admin in God Mode must see unassigned 0-member organizations'
    );
    assert.equal(
      godLogin.context.organizations.some((o) => o.orgId === bobReg.context!.activeOrg.orgId),
      true,
      'Super-Admin in God Mode must see customer-created organizations'
    );

    // 5. Super-Admin in God Mode can switch into the unassigned 0-member organization and mutate it
    const switchedCtx = tenantMgr.switchOrganization(godLogin.sessionToken, unassignedOrg.orgId);
    assert.equal(switchedCtx?.isSuperAdminGodMode, true);
    assert.equal(switchedCtx?.activeOrg.orgId, unassignedOrg.orgId);

    const createdKey = tenantMgr.createOrgApiKey({
      actorUserId: switchedCtx!.user.userId,
      orgId: unassignedOrg.orgId,
      label: 'God Mode Diagnostic Key',
      scopes: ['runs:trigger', 'verdicts:read'],
    });
    assert.equal(createdKey.apiKey.orgId, unassignedOrg.orgId);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


