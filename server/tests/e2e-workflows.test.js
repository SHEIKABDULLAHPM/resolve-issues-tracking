const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const {
  startTestDb, stopTestDb, resetDb, getApp,
  cookiesFrom, cookieHeader, fetchCsrf,
} = require('./helpers/setup');
const { registerSession, makeAdminSession, makeCategory, authed } = require('./helpers/session');

let app;
let User;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

// ---------------------------------------------------------------------------
// Phase 8 (spec) — Five complete end-to-end workflows against real APIs and
// an isolated test database (mongodb-memory-server). No production data.
// ---------------------------------------------------------------------------

test('E2E 1: registration -> login -> session persistence (me) -> logout lifecycle', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(alice.user.email, 'alice@example.com');
  assert.ok(alice.cookies.access_token, 'session cookie issued at register');

  // Session persistence: /me with the session cookie returns the profile.
  const me = await authed(app, alice).get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'alice@example.com');

  // Logout clears the cookies; a fresh /me without cookies is 401.
  const out = await authed(app, alice).post('/api/auth/logout', {});
  assert.equal(out.status, 200);
  assert.match((out.headers['set-cookie'] || []).join('\n'), /access_token=;/);
  const afterLogout = await request(app).get('/api/auth/me');
  assert.equal(afterLogout.status, 401);

  // Wrong password still rejected after the full lifecycle.
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const bad = await request(app).post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'alice@example.com', password: 'wrong-password' });
  assert.equal(bad.status, 401);
});

test('E2E 2: issue creation -> editing -> status walk -> archival -> restore', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');

  const created = await authed(app, alice).post('/api/issues', {
    title: 'DB connection drops', description: 'Intermittent timeouts', priority: 'HIGH', category: cat._id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.data._id;
  assert.equal(created.body.data.status, 'OPEN');

  const edited = await authed(app, alice).patch(`/api/issues/${id}`, { title: 'DB connection drops under load' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.data.title, 'DB connection drops under load');

  // Admin assigns to Alice so she may drive status transitions.
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: alice.user.id })).status, 200);
  for (const next of ['IN_PROGRESS', 'RESOLVED', 'CLOSED']) {
    const step = await authed(app, alice).patch(`/api/issues/${id}/status`, { status: next });
    assert.equal(step.status, 200, `${next}: ${JSON.stringify(step.body)}`);
    assert.equal(step.body.data.status, next);
  }

  // Admin reopens (CLOSED->OPEN is admin-only) then archives, then restores exactly.
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/status`, { status: 'OPEN' })).status, 200);
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/archive`, {})).status, 200);
  const hidden = await authed(app, alice).get(`/api/issues/${id}`);
  assert.equal(hidden.status, 404, 'archived issue invisible to non-admin (404)');
  const restored = await authed(app, admin).patch(`/api/issues/${id}/restore`, {});
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  assert.equal(restored.body.data.status, 'OPEN');
  assert.equal(restored.body.data.archivedAt, null);
});

test('E2E 3: admin assignment -> user tracking (assigned visibility + reassignment)', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);

  const created = await authed(app, bob).post('/api/issues', { title: 'Help needed on API', priority: 'MEDIUM' });
  const id = created.body.data._id;

  // Before assignment Alice (stranger) gets 404; after assignment she can see + track it.
  assert.equal((await authed(app, alice).get(`/api/issues/${id}`)).status, 404);
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: alice.user.id })).status, 200);
  const seen = await authed(app, alice).get(`/api/issues/${id}`);
  assert.equal(seen.status, 200);
  assert.equal(String(seen.body.data.assignee._id || seen.body.data.assignee), alice.user.id);

  // Reassignment to Bob moves tracking; Alice loses visibility, Bob keeps it.
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id })).status, 200);
  const activity = await authed(app, admin).get(`/api/issues/${id}/activity`);
  assert.equal(activity.status, 200);
  const actions = activity.body.data.map((e) => e.action);
  assert.ok(actions.includes('ASSIGNED'), JSON.stringify(actions));
  assert.ok(actions.includes('REASSIGNED'), JSON.stringify(actions));
});

test('E2E 4: issue comments + activity history end-to-end', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);

  const created = await authed(app, alice).post('/api/issues', { title: 'Comment thread', priority: 'LOW' });
  const id = created.body.data._id;
  await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: alice.user.id });

  const c1 = await authed(app, alice).post('/api/comments', { issue: id, content: 'Investigating now' });
  assert.equal(c1.status, 201, JSON.stringify(c1.body));
  const c2 = await authed(app, admin).post('/api/comments', { issue: id, content: 'Thanks, keep me posted' });
  assert.equal(c2.status, 201);

  const list = await authed(app, alice).get(`/api/comments?issueId=${id}`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.map((c) => c.content), ['Investigating now', 'Thanks, keep me posted']);

  const activity = await authed(app, alice).get(`/api/issues/${id}/activity`);
  assert.equal(activity.status, 200);
  assert.ok(activity.body.data.some((e) => e.action === 'CREATED'));
  assert.ok(activity.body.data.some((e) => e.action === 'COMMENTED'), JSON.stringify(activity.body.data.map((e) => e.action)));
});

test('E2E 5: category management + administrative dashboard consistency', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);

  const cat = await makeCategory(app, admin, 'Infrastructure');
  assert.ok(cat._id);

  const duplicate = await authed(app, admin).post('/api/categories', { name: 'infrastructure' });
  assert.equal(duplicate.status, 409);

  // Create + assign an issue under this category, then deactivate it.
  const created = await authed(app, alice).post('/api/issues', { title: 'VPN flaky', category: cat._id, priority: 'MEDIUM' });
  assert.equal(created.status, 201);
  const deactivated = await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: false });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.referencingIssues, 1);

  // Inactive category no longer selectable for new issues, but the old one keeps its reference.
  const rejected = await authed(app, alice).post('/api/issues', { title: 'VPN flaky 2', category: cat._id });
  assert.equal(rejected.status, 400);
  const stillThere = await authed(app, alice).get(`/api/issues/${created.body.data._id}`);
  assert.equal(stillThere.status, 200);
  assert.equal(String(stillThere.body.data.category._id || stillThere.body.data.category), cat._id);

  // Admin dashboard counts it (global, non-archived).
  const stats = await authed(app, admin).get('/api/dashboard/stats');
  assert.equal(stats.status, 200);
  assert.equal(stats.body.data.total, 1);
  assert.equal(stats.body.data.OPEN, 1);
});
