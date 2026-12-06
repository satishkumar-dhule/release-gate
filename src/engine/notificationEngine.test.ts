import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSeedNotifications,
  filterNotifications,
  notificationStore,
  notify,
  playNotificationChime,
  type AppNotification,
} from './notificationEngine';

test('createSeedNotifications produces deterministic initial fleet notifications', () => {
  const seeds = createSeedNotifications();
  assert.equal(seeds.length, 3);
  assert.ok(seeds.some((s) => s.category === 'GATE_RUN'));
  assert.ok(seeds.some((s) => s.category === 'QUOTA_CAPACITY'));
  assert.ok(seeds.some((s) => s.category === 'SECURITY_AUDIT'));
  for (const s of seeds) {
    assert.ok(s.id.startsWith('notif-seed-'));
    assert.ok(s.timestamp.length > 10);
    assert.ok(s.title.length > 0);
  }
});

test('filterNotifications correctly filters by search, category, severity, and unreadOnly', () => {
  const sampleNotifications: AppNotification[] = [
    {
      id: 'n1',
      title: 'Run Diff Passed',
      message: 'All 3 checks passed on www',
      severity: 'success',
      category: 'GATE_RUN',
      timestamp: new Date().toISOString(),
      read: false,
      traceId: 'tr-01',
    },
    {
      id: 'n2',
      title: 'Quota Warning',
      message: 'Capacity reached 80% of daily runs limit',
      severity: 'warning',
      category: 'QUOTA_CAPACITY',
      timestamp: new Date().toISOString(),
      read: true,
      traceId: 'tr-02',
    },
    {
      id: 'n3',
      title: 'User Allocated',
      message: 'Allocated user @priya to Enterprise org',
      severity: 'info',
      category: 'TENANT_RBAC',
      timestamp: new Date().toISOString(),
      read: false,
      traceId: 'tr-03',
    },
    {
      id: 'n4',
      title: 'Auth Secret Rejected',
      message: 'Invalid HMAC Bearer token on /api/v1/superadmin',
      severity: 'error',
      category: 'SECURITY_AUDIT',
      timestamp: new Date().toISOString(),
      read: false,
      traceId: 'tr-04',
    },
  ];

  // 1. Search text
  const searchRes = filterNotifications(sampleNotifications, { search: 'quota' });
  assert.equal(searchRes.length, 1);
  assert.equal(searchRes[0].id, 'n2');

  // 2. Category filter
  const catRes = filterNotifications(sampleNotifications, { category: 'TENANT_RBAC' });
  assert.equal(catRes.length, 1);
  assert.equal(catRes[0].id, 'n3');

  // 3. Severity filter
  const errRes = filterNotifications(sampleNotifications, { severity: 'error' });
  assert.equal(errRes.length, 1);
  assert.equal(errRes[0].id, 'n4');

  // 4. Unread only
  const unreadRes = filterNotifications(sampleNotifications, { unreadOnly: true });
  assert.equal(unreadRes.length, 3);
  assert.ok(!unreadRes.some((n) => n.id === 'n2'));
});

test('notificationStore and notify dispatcher manage notifications lifecycle', () => {
  notificationStore.clearAll();
  assert.equal(notificationStore.getNotifications().length, 0);
  assert.equal(notificationStore.getUnreadCount(), 0);

  let notifiedCount = 0;
  const unsubscribe = notificationStore.subscribe((list) => {
    notifiedCount = list.length;
  });

  const notif1 = notify.success('Canary Check Completed', 'T01 header check matched 100%', {
    category: 'GATE_RUN',
    traceId: 'tr-test-100',
    actionLabel: '2. Compare',
    actionViewMode: 'workbench',
  });

  assert.equal(notif1.severity, 'success');
  assert.equal(notif1.category, 'GATE_RUN');
  assert.equal(notifiedCount, 1);
  assert.equal(notificationStore.getUnreadCount(), 1);

  const notif2 = notify.warning('Daily Quota 75%', 'Used 75/100 daily synthetic runs', {
    category: 'QUOTA_CAPACITY',
  });

  assert.equal(notifiedCount, 2);
  assert.equal(notificationStore.getUnreadCount(), 2);

  // Mark single as read
  notificationStore.markAsRead(notif1.id);
  assert.equal(notificationStore.getUnreadCount(), 1);

  // Mark all as read
  notificationStore.markAllAsRead();
  assert.equal(notificationStore.getUnreadCount(), 0);

  // Audio preference toggle & safe chime execution
  notificationStore.setAudioEnabled(true);
  assert.equal(notificationStore.isAudioEnabled(), true);
  assert.doesNotThrow(() => playNotificationChime('success'));
  assert.doesNotThrow(() => playNotificationChime('warning'));
  assert.doesNotThrow(() => playNotificationChime('error'));

  // Clean up
  unsubscribe();
});
