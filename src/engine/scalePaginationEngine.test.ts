import test from 'node:test';
import assert from 'node:assert/strict';
import type { SaaSPlanTier } from './saasTenantEngine';
import {
  buildCompactPageWindow,
  classifyOrgQuotaHealth,
  generateScaleBenchmarkDataset,
  paginateArray,
  queryPaginatedOrganizations,
  queryPaginatedUsers,
  searchTypeaheadOrgs,
  searchTypeaheadUsers,
  type OrgAllocationFilter,
  type OrgPlanFilter,
  type OrgQuotaHealthFilter,
  type OrgScaleQueryOptions,
  type OrgSortField,
  type ScalableOrgRecordLike,
  type ScalableUserRecordLike,
  type SortDirection,
  type UserAllocationFilter,
  type UserAuthProviderFilter,
  type UserScaleQueryOptions,
  type UserSortField,
  type UserStatusFilter,
} from './scalePaginationEngine';

function makeOrg(overrides: Partial<ScalableOrgRecordLike> = {}): ScalableOrgRecordLike {
  return {
    orgId: overrides.orgId ?? 'org-1',
    slug: overrides.slug ?? 'org-1',
    name: overrides.name ?? 'Org One',
    planTier: (overrides.planTier ?? 'PRO') as SaaSPlanTier,
    ownerId: overrides.ownerId ?? 'usr-1',
    createdAt: '2026-01-01T00:00:00Z',
    propertyIds: ['www', 'trailhead'],
    propertiesCount: 2,
    quotas: {
      maxProperties: 5,
      maxDailyRuns: 100,
      maxMonthlyAiEvaluations: 300,
      runsUsedToday: 10,
      aiEvaluationsUsedMonth: 50,
    },
    ...overrides,
  };
}

function makeUser(overrides: Partial<ScalableUserRecordLike> = {}): ScalableUserRecordLike {
  return {
    userId: overrides.userId ?? 'usr-1',
    handle: overrides.handle ?? 'op-1',
    email: overrides.email ?? 'op-1@example.com',
    displayName: overrides.displayName ?? 'Op One',
    defaultOrgId: overrides.defaultOrgId ?? 'org-1',
    createdAt: '2026-01-01T00:00:00Z',
    status: 'ACTIVE',
    authProvider: 'LOCAL',
    ...overrides,
  };
}

test('paginateArray clamps page/pageSize and returns 1-indexed coordinates', () => {
  const items = Array.from({ length: 100 }, (_, i) => i);
  const p = paginateArray(items, 3, 10);
  assert.equal(p.page, 3);
  assert.equal(p.pageSize, 10);
  assert.equal(p.totalItems, 100);
  assert.equal(p.totalPages, 10);
  assert.equal(p.startIndex, 21);
  assert.equal(p.endIndex, 30);
  assert.deepEqual(p.items, [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
  assert.equal(p.hasPrevPage, true);
  assert.equal(p.hasNextPage, true);
});

test('paginateArray clamps out-of-range page and pageSize', () => {
  const items = [1, 2, 3];
  const oversized = paginateArray(items, 1, 9999);
  assert.equal(oversized.pageSize, 500);
  assert.equal(oversized.totalPages, 1);
  const last = paginateArray(items, 9999, 1);
  assert.equal(last.page, 3);
  const empty = paginateArray([], 1, 25);
  assert.equal(empty.totalItems, 0);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.hasNextPage, false);
});

test('buildCompactPageWindow produces ellipsis-aware window for many pages', () => {
  const small = buildCompactPageWindow(2, 5);
  assert.deepEqual(small, [1, 2, 3, 4, 5]);
  const large = buildCompactPageWindow(50, 100, 7);
  assert.deepEqual(large, [1, '...', 49, 50, 51, '...', 100]);
  const edge = buildCompactPageWindow(1, 100, 7);
  assert.deepEqual(edge, [1, 2, '...', 100]);
});

test('queryPaginatedOrganizations paginates, filters, sorts, and aggregates facets', () => {
  const orgs: ScalableOrgRecordLike[] = [
    makeOrg({ orgId: 'org-a', name: 'Alpha', planTier: 'ENTERPRISE', ownerId: 'u1', members: [{ userId: 'u1', handle: 'u1', email: 'u1@x.com', displayName: 'U1', role: 'OWNER' }], quotas: { maxProperties: 15, maxDailyRuns: 500, maxMonthlyAiEvaluations: 1500, runsUsedToday: 500, aiEvaluationsUsedMonth: 1500 } }),
    makeOrg({ orgId: 'org-b', name: 'Beta', planTier: 'FREE', ownerId: 'unassigned', members: [], propertyIds: ['www'], propertiesCount: 1, quotas: { maxProperties: 2, maxDailyRuns: 15, maxMonthlyAiEvaluations: 30, runsUsedToday: 0, aiEvaluationsUsedMonth: 0 } }),
    makeOrg({ orgId: 'org-c', name: 'Gamma', planTier: 'PRO', ownerId: 'u2', members: [{ userId: 'u2', handle: 'u2', email: 'u2@x.com', displayName: 'U2', role: 'ADMIN' }], quotas: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300, runsUsedToday: 150, aiEvaluationsUsedMonth: 300 } }),
  ];

  const page1 = queryPaginatedOrganizations(orgs, { page: 1, pageSize: 2 });
  assert.equal(page1.totalItems, 3);
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.hasNextPage, true);

  const search = queryPaginatedOrganizations(orgs, { searchQuery: 'alpha' });
  assert.equal(search.totalItems, 1);
  assert.equal(search.items[0].orgId, 'org-a');

  const plan = queryPaginatedOrganizations(orgs, { planFilter: 'FREE' as OrgPlanFilter });
  assert.equal(plan.totalItems, 1);
  assert.equal(plan.items[0].orgId, 'org-b');

  const unassigned = queryPaginatedOrganizations(orgs, { allocationFilter: 'UNASSIGNED' as OrgAllocationFilter });
  assert.equal(unassigned.totalItems, 1);
  assert.equal(unassigned.items[0].orgId, 'org-b');

  const facets = queryPaginatedOrganizations(orgs, {});
  assert.equal(facets.facets.totalOrgs, 3);
  assert.equal(facets.facets.allocatedCount, 2);
  assert.equal(facets.facets.unassignedCount, 1);
  assert.equal(facets.facets.byPlanTier.ENTERPRISE, 1);
  assert.equal(facets.facets.byPlanTier.FREE, 1);
  assert.equal(facets.facets.byPlanTier.PRO, 1);
  assert.equal(facets.facets.atLimitCount, 2); // org-a (runs 100%) + org-c (runs/vlm 100%+)
  assert.equal(facets.facets.healthyCount, 1); // org-b

  const sorted = queryPaginatedOrganizations(orgs, { sortBy: 'NAME' as OrgSortField, sortDir: 'DESC' as SortDirection });
  assert.equal(sorted.items[0].orgId, 'org-c');
  assert.equal(sorted.items[2].orgId, 'org-a');
});

test('queryPaginatedUsers paginates, filters, and aggregates facets', () => {
  const users: ScalableUserRecordLike[] = [
    makeUser({ userId: 'u1', handle: 'alice', email: 'alice@example.com', status: 'ACTIVE', authProvider: 'GOOGLE', allocatedOrgs: [{ orgId: 'o1', slug: 'o1', name: 'O1', planTier: 'PRO', role: 'OWNER' }] }),
    makeUser({ userId: 'u2', handle: 'bob', email: 'bob@example.com', status: 'SUSPENDED', authProvider: 'LOCAL', allocatedOrgs: [] }),
    makeUser({ userId: 'u3', handle: 'carol', email: 'carol@example.com', status: 'ACTIVE', authProvider: 'SSO', allocatedOrgs: [{ orgId: 'o1', slug: 'o1', name: 'O1', planTier: 'PRO', role: 'VIEWER' }] }),
  ];

  const page = queryPaginatedUsers(users, { page: 1, pageSize: 2 });
  assert.equal(page.totalItems, 3);
  assert.equal(page.items.length, 2);
  assert.equal(page.hasNextPage, true);

  const status = queryPaginatedUsers(users, { statusFilter: 'SUSPENDED' as UserStatusFilter });
  assert.equal(status.totalItems, 1);
  assert.equal(status.items[0].handle, 'bob');

  const orphaned = queryPaginatedUsers(users, { allocationFilter: 'ORPHANED' as UserAllocationFilter });
  assert.equal(orphaned.totalItems, 1);
  assert.equal(orphaned.items[0].handle, 'bob');

  const provider = queryPaginatedUsers(users, { authProviderFilter: 'GOOGLE' as UserAuthProviderFilter });
  assert.equal(provider.totalItems, 1);
  assert.equal(provider.items[0].handle, 'alice');

  const searchMatch = queryPaginatedUsers(users, { search: 'carol' });
  assert.equal(searchMatch.totalItems, 1);
  assert.equal(searchMatch.items[0].handle, 'carol');

  const sortedDesc = queryPaginatedUsers(users, { sortBy: 'HANDLE', sortDir: 'desc' });
  assert.equal(sortedDesc.items[0].handle, 'carol');
  assert.equal(sortedDesc.items[2].handle, 'alice');

  const facets = queryPaginatedUsers(users, {});
  assert.equal(facets.facets.totalUsers, 3);
  assert.equal(facets.facets.activeCount, 2);
  assert.equal(facets.facets.suspendedCount, 1);
  assert.equal(facets.facets.byAuthProvider.GOOGLE, 1);
});

test('searchTypeaheadOrgs ranks exact/prefix matches first', () => {
  const orgs: ScalableOrgRecordLike[] = [
    makeOrg({ orgId: 'org-x', name: 'Acme Global', slug: 'acme-global' }),
    makeOrg({ orgId: 'org-y', name: 'Beta Corp', slug: 'beta-corp' }),
    makeOrg({ orgId: 'org-z', name: 'Gamma Labs', slug: 'gamma-labs' }),
  ];
  const exact = searchTypeaheadOrgs(orgs, 'acme-global', 10);
  assert.equal(exact[0].orgId, 'org-x');
  assert.equal(exact[0].score, 100);
  const prefix = searchTypeaheadOrgs(orgs, 'beta', 10);
  assert.equal(prefix[0].orgId, 'org-y');
  const empty = searchTypeaheadOrgs(orgs, '', 2);
  assert.equal(empty.length, 2);
});

test('searchTypeaheadUsers ranks exact/prefix matches first', () => {
  const users: ScalableUserRecordLike[] = [
    makeUser({ userId: 'u1', handle: 'alice', email: 'alice@example.com' }),
    makeUser({ userId: 'u2', handle: 'bob', email: 'bob@example.com' }),
  ];
  const exact = searchTypeaheadUsers(users, 'alice@example.com', 10);
  assert.equal(exact[0].userId, 'u1');
  assert.equal(exact[0].score, 100);
  const bounded = searchTypeaheadUsers(users, '', 1);
  assert.equal(bounded.length, 1);
});

test('classifyOrgQuotaHealth returns HEALTHY / WARNING / AT_LIMIT', () => {
  const healthy = classifyOrgQuotaHealth(makeOrg({ quotas: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300, runsUsedToday: 10, aiEvaluationsUsedMonth: 50 }, propertyIds: ['www'] }));
  assert.equal(healthy.status, 'HEALTHY');
  const atLimit = classifyOrgQuotaHealth(makeOrg({ quotas: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300, runsUsedToday: 100, aiEvaluationsUsedMonth: 300 }, propertyIds: ['www', 'trailhead', 'help', 'appexchange', 'developer', 'status', 'login', 'extra'] }));
  assert.equal(atLimit.status, 'AT_LIMIT');
  const warning = classifyOrgQuotaHealth(makeOrg({ quotas: { maxProperties: 5, maxDailyRuns: 100, maxMonthlyAiEvaluations: 300, runsUsedToday: 80, aiEvaluationsUsedMonth: 240 }, propertyIds: ['www'] }));
  assert.equal(warning.status, 'WARNING');
});

test('generateScaleBenchmarkDataset produces bounded deterministic cohorts', () => {
  const ds = generateScaleBenchmarkDataset({ orgCount: 2000, userCount: 20000 });
  assert.equal(ds.organizations.length, 2000);
  assert.equal(ds.users.length, 20000);
  // Overshoot is clamped
  const big = generateScaleBenchmarkDataset({ orgCount: 99999, userCount: 99999 });
  assert.ok(big.organizations.length <= 25_000);
  assert.ok(big.users.length <= 100_000);
  // Deterministic
  const ds2 = generateScaleBenchmarkDataset({ orgCount: 2000, userCount: 20000 });
  assert.deepEqual(ds, ds2);
});

test('queryPaginatedOrganizations respects OrgScaleQueryOptions defaults', () => {
  const orgs = [makeOrg(), makeOrg()];
  const result = queryPaginatedOrganizations(orgs, {});
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 25);
  assert.equal(result.totalItems, 2);
  assert.equal(result.allMatchingOrgIds.length, 2);
});

test('queryPaginatedUsers respects UserScaleQueryOptions defaults', () => {
  const users = [makeUser(), makeUser()];
  const result = queryPaginatedUsers(users, {});
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 25);
  assert.equal(result.totalItems, 2);
  assert.equal(result.allMatchingUserIds.length, 2);
});
