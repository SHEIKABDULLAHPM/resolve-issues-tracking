const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, authed } = require('./helpers/session');

let app;
let User;
let Issue;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

test('dashboard: unauthenticated -> 401', async () => {
  const res = await request(app).get('/api/dashboard/stats');
  assert.equal(res.status, 401);
});

test('dashboard: USER scoped to own + assigned; ADMIN global; archived excluded; counts match raw MongoDB', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);

  const a1 = await authed(app, alice).post('/api/issues', { title: 'Alice issue one', priority: 'MEDIUM' });
  assert.equal(a1.status, 201, JSON.stringify(a1.body));
  const a2 = await authed(app, alice).post('/api/issues', { title: 'Alice issue two', priority: 'HIGH' });
  assert.equal(a2.status, 201);
  const b1 = await authed(app, bob).post('/api/issues', { title: 'Bob issue one', priority: 'LOW' });
  assert.equal(b1.status, 201);

  // Admin archives one of Bob's issues -> excluded from all stats
  const arch = await authed(app, admin).patch(`/api/issues/${b1.body.data._id}/archive`, {});
  assert.equal(arch.status, 200, JSON.stringify(arch.body));

  // Admin assigns Alice's first issue to Bob -> Bob sees it via assignee
  const assigned = await authed(app, admin).patch(`/api/issues/${a1.body.data._id}/assign`, { assignee: bob.user.id });
  assert.equal(assigned.status, 200);

  // Raw DB verification (independent of the API under test)
  const adminScope = { archivedAt: null };
  const bobScope = { archivedAt: null, $or: [{ reporter: bob.user.id }, { assignee: bob.user.id }] };
  const [adminTotal, bobTotal, bobOpen] = await Promise.all([
    Issue.countDocuments(adminScope),
    Issue.countDocuments(bobScope),
    Issue.countDocuments({ ...bobScope, status: 'OPEN' }),
  ]);
  assert.equal(adminTotal, 2); // a1 + a2 (b1 archived)
  assert.equal(bobTotal, 1); // only a1 via assignee (own archived excluded)

  const bobStats = await authed(app, bob).get('/api/dashboard/stats');
  assert.equal(bobStats.status, 200, JSON.stringify(bobStats.body));
  assert.equal(bobStats.body.data.total, bobTotal);
  assert.equal(bobStats.body.data.open, bobOpen);
  assert.equal(bobStats.body.data.OPEN, bobOpen);
  assert.equal(bobStats.body.data.RESOLVED, 0);

  const adminStats = await authed(app, admin).get('/api/dashboard/stats');
  assert.equal(adminStats.status, 200);
  assert.equal(adminStats.body.data.total, adminTotal);
  const bucketSum = adminStats.body.data.OPEN + adminStats.body.data.IN_PROGRESS
    + adminStats.body.data.RESOLVED + adminStats.body.data.CLOSED;
  assert.equal(bucketSum, adminStats.body.data.total);
});

test('dashboard: status buckets reflect real transitions', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);

  const created = await authed(app, alice).post('/api/issues', { title: 'Bucket issue', priority: 'LOW' });
  assert.equal(created.status, 201);
  const id = created.body.data._id;
  await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: alice.user.id });
  assert.equal((await authed(app, alice).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' })).status, 200);
  assert.equal((await authed(app, alice).patch(`/api/issues/${id}/status`, { status: 'RESOLVED' })).status, 200);

  const scope = { archivedAt: null, $or: [{ reporter: alice.user.id }, { assignee: alice.user.id }] };
  const [expectedTotal, expectedResolved] = await Promise.all([
    Issue.countDocuments(scope),
    Issue.countDocuments({ ...scope, status: 'RESOLVED' }),
  ]);

  const stats = await authed(app, alice).get('/api/dashboard/stats');
  assert.equal(stats.status, 200);
  assert.equal(stats.body.data.total, expectedTotal);
  assert.equal(stats.body.data.resolved, expectedResolved);
  assert.equal(stats.body.data.RESOLVED, 1);
  assert.equal(stats.body.data.OPEN, 0);
});
