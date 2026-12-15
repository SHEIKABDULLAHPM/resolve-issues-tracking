const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { startTestDb, stopTestDb, resetDb, getApp, cookieHeader, cookiesFrom, fetchCsrf } = require('./helpers/setup');
const { registerSession, makeAdminSession, authed } = require('./helpers/session');

let app;
let User;
let Issue;
let Activity;
let AuditLog;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
  Activity = require('../src/models/activity.model');
  AuditLog = require('../src/models/auditLog.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

test('admin can deactivate/activate; audit recorded; self-deactivation -> 400; validation errors', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);

  const off = await authed(app, admin).patch(`/api/admin/users/${alice.user.id}/status`, { isActive: false });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.user.isActive, false);

  const audit = await AuditLog.findOne({ action: 'USER_ACTIVATION_CHANGED', targetId: alice.user.id });
  assert.ok(audit, 'activation change audited');
  assert.equal(String(audit.actor), String(admin.user.id));

  const on = await authed(app, admin).patch(`/api/admin/users/${alice.user.id}/status`, { isActive: true });
  assert.equal(on.body.user.isActive, true);

  const self = await authed(app, admin).patch(`/api/admin/users/${admin.user.id}/status`, { isActive: false });
  assert.equal(self.status, 400);

  assert.equal((await authed(app, admin).patch(`/api/admin/users/${alice.user.id}/status`, { isActive: 'no' })).status, 400);
  assert.equal((await authed(app, admin).patch('/api/admin/users/bad-id/status', { isActive: false })).status, 400);
  assert.equal((await authed(app, admin).patch('/api/admin/users/507f1f77bcf86cd799439011/status', { isActive: false })).status, 404);
});

test('USER cannot toggle activation (403)', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  assert.equal((await authed(app, alice).patch(`/api/admin/users/${bob.user.id}/status`, { isActive: false })).status, 403);
});

test('deactivated user: login -> generic 401; existing session -> 401 everywhere', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  await authed(app, admin).patch(`/api/admin/users/${alice.user.id}/status`, { isActive: false });

  // Existing (pre-deactivation) session cookie:
  const me = await authed(app, alice).get('/api/auth/me');
  assert.equal(me.status, 401);

  // Fresh login attempt (valid CSRF, correct password):
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const login = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(login.status, 401);
  assert.equal(login.body.message, 'Invalid credentials');
  assert.equal(cookiesFrom(login).access_token, undefined);

  // Reactivation restores login.
  await authed(app, admin).patch(`/api/admin/users/${alice.user.id}/status`, { isActive: true });
  const { cookies: c2, csrfToken: t2 } = await fetchCsrf(request, app);
  const relogin = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(c2))
    .set('x-csrf-token', t2)
    .send({ email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(relogin.status, 200);
});

test('inactive user cannot be assigned (400); active can; records preserved on deactivation', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);

  const created = await authed(app, alice).post('/api/issues', { title: 'Assignment checks' });
  assert.equal(created.status, 201);
  const id = created.body.data._id;

  await authed(app, admin).patch(`/api/admin/users/${bob.user.id}/status`, { isActive: false });

  const assignInactive = await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });
  assert.equal(assignInactive.status, 400);
  assert.match(assignInactive.body.message, /inactive/i);

  await authed(app, admin).patch(`/api/admin/users/${bob.user.id}/status`, { isActive: true });
  const assignActive = await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });
  assert.equal(assignActive.status, 200);
  await authed(app, admin).patch(`/api/admin/users/${bob.user.id}/status`, { isActive: false });

  // Bob's existing assignment + issue + activity survive deactivation.
  const stored = await Issue.findById(id);
  assert.equal(String(stored.assignee), bob.user.id);
  assert.ok(await Activity.findOne({ issue: id, action: 'CREATED' }));
  assert.ok(await User.findById(bob.user.id), 'user record preserved (never deleted)');
});
