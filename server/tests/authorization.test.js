const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const {
  startTestDb, stopTestDb, resetDb, getApp,
  cookiesFrom, cookieHeader, fetchCsrf,
} = require('./helpers/setup');

let app;
let User;
let Issue;
let Comment;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
  Comment = require('../src/models/comment.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

async function registerAndJar({ username, email, password = 'supersecret1' }) {
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/register')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ username, email, password });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const jar = cookiesFrom(res);
  // Fresh user-bound CSRF for subsequent mutations in this session.
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar, cookies: merged, csrfToken: merged.csrf_token, user: res.body.user };
}

async function makeAdminDirectly() {
  const admin = await User.create({
    username: 'rootadmin', email: 'admin@example.com', password: 'adminsecret1', role: 'ADMIN',
  });
  // Log in through the real flow to get genuine cookies.
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'admin@example.com', password: 'adminsecret1' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const jar = cookiesFrom(res);
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar: merged, csrfToken: merged.csrf_token, user: admin.toPublicProfile() };
}

test('protected routes: unauthenticated issue/comment/dashboard/admin -> 401', async () => {
  for (const [method, url] of [
    ['get', '/api/issues'],
    ['get', '/api/dashboard/stats'],
    ['get', '/api/admin/users'],
    ['get', '/api/comments?issueId=507f1f77bcf86cd799439011'],
  ]) {
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `${method.toUpperCase()} ${url} expected 401, got ${res.status}`);
    assert.equal(res.body.success, false);
  }
  // Mutating without auth (and without CSRF user binding) must not succeed.
  const created = await request(app).post('/api/issues').send({ title: 'x' });
  assert.ok([401, 403].includes(created.status), `POST /api/issues anon expected 401/403 got ${created.status}`);
});

test('health remains public (only unauthenticated endpoint)', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
});

test('CORS allows the configured client with credentials and rejects untrusted origins', async () => {
  const allowed = await request(app)
    .get('/api/health')
    .set('Origin', 'http://localhost:5173');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');

  const untrustedRead = await request(app)
    .get('/api/health')
    .set('Origin', 'https://untrusted.example');
  assert.equal(untrustedRead.headers['access-control-allow-origin'], undefined);

  const untrustedMutation = await request(app)
    .post('/api/auth/register')
    .set('Origin', 'https://untrusted.example')
    .send({ username: 'alice', email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(untrustedMutation.status, 403);
  assert.match(untrustedMutation.body.message, /CSRF/i);
});

test('USER: authenticated workflows still work (issues, comments, dashboard)', async () => {
  const { cookies, csrfToken, user } = await registerAndJar({ username: 'alice', email: 'alice@example.com' });

  // Create issue (mutating: needs CSRF header).
  // Phase 4: canonical uppercase enums; server forces reporter + OPEN.
  const created = await request(app)
    .post('/api/issues')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ title: 'Broken login', description: 'Cannot sign in', priority: 'HIGH' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const issueId = created.body.data._id || created.body.data.id;
  assert.ok(issueId);
  // reporter is populated { _id, ... } by Phase-4 service responses.
  const reporterId = created.body.data.reporter?._id || created.body.data.reporter;
  assert.equal(String(reporterId), user.id);
  assert.equal(created.body.data.status, 'OPEN');
  assert.equal(created.body.data.priority, 'HIGH');

  // List + get
  const list = await request(app).get('/api/issues').set('Cookie', cookieHeader(cookies));
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body.data));
  assert.ok(list.body.pagination, 'Phase-4 list envelope includes pagination');

  const one = await request(app).get(`/api/issues/${issueId}`).set('Cookie', cookieHeader(cookies));
  assert.equal(one.status, 200);

  // Update via Phase-4 PATCH edit endpoint (creator may edit title on own
  // OPEN unassigned issue).
  const updated = await request(app)
    .patch(`/api/issues/${issueId}`)
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ title: 'Broken login (updated)' });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));

  // Dashboard
  const dash = await request(app).get('/api/dashboard/stats').set('Cookie', cookieHeader(cookies));
  assert.equal(dash.status, 200);
  assert.equal(dash.body.data.total, 1);

  // Comment creation remains available for an issue the user can access.
  const comment = await request(app)
    .post('/api/comments')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ content: 'Confirmed', issue: issueId });
  assert.equal(comment.status, 201, JSON.stringify(comment.body));

  const del = await request(app)
    .delete(`/api/issues/${issueId}`)
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken);
  // Phase 4: DELETE now archives (soft) instead of hard-deleting. The
  // creator's own issue is still OPEN+unassigned here, so archival succeeds
  // and the document is retained with archivedAt set.
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.ok(del.body.data.archivedAt, 'DELETE archived the issue (soft delete)');
  const { default: IssueModel } = { default: require('../src/models/issue.model') };
  assert.ok(await IssueModel.findById(issueId), 'issue document retained after DELETE (archival)');
});

test('USER on admin route -> 403', async () => {
  const { cookies } = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const res = await request(app).get('/api/admin/users').set('Cookie', cookieHeader(cookies));
  assert.equal(res.status, 403);
  assert.equal(res.body.success, false);
});

test('ADMIN on admin route -> 200 with real user list, no passwords', async () => {
  await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const { jar } = await makeAdminDirectly();

  const res = await request(app).get('/api/admin/users').set('Cookie', cookieHeader(jar));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(Array.isArray(res.body.data));
  const emails = res.body.data.map((u) => u.email);
  assert.ok(emails.includes('alice@example.com'));
  assert.ok(emails.includes('admin@example.com'));
  for (const u of res.body.data) assert.equal(u.password, undefined);
  const adminRow = res.body.data.find((u) => u.email === 'admin@example.com');
  assert.equal(adminRow.role, 'ADMIN');
});

test('demoted/deleted user: DB-backed auth rejects stale cookie role', async () => {
  const { jar, user } = await makeAdminDirectly();
  // Demote in DB: existing cookie still says ADMIN, DB now says USER.
  await User.findByIdAndUpdate(user.id, { role: 'USER' });
  const res = await request(app).get('/api/admin/users').set('Cookie', cookieHeader(jar));
  assert.equal(res.status, 403);

  // Delete user entirely: cookie now yields 401 on /me.
  await User.findByIdAndDelete(user.id);
  const me = await request(app).get('/api/auth/me').set('Cookie', cookieHeader(jar));
  assert.equal(me.status, 401);
});

test('CSRF: authenticated mutation without token -> 403; with token -> success', async () => {
  const { cookies } = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const noToken = await request(app)
    .post('/api/issues')
    .set('Cookie', cookieHeader(cookies))
    .send({ title: 'no csrf' });
  assert.equal(noToken.status, 403);

  const stored = await Issue.countDocuments();
  assert.equal(stored, 0, 'rejected request must not persist');
});

test('comments validate issue access for both reads and writes', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const carol = await registerAndJar({ username: 'carol', email: 'carol@example.com' });
  const created = await request(app)
    .post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: 'Private issue' });
  assert.equal(created.status, 201);
  const issueId = created.body.data._id;

  const outsiderRead = await request(app)
    .get(`/api/comments?issueId=${issueId}`)
    .set('Cookie', cookieHeader(carol.cookies));
  assert.equal(outsiderRead.status, 404);

  const outsiderWrite = await request(app)
    .post('/api/comments')
    .set('Cookie', cookieHeader(carol.cookies))
    .set('x-csrf-token', carol.csrfToken)
    .send({ issue: issueId, content: 'Unauthorized comment' });
  assert.equal(outsiderWrite.status, 404);

  const ownComment = await request(app)
    .post('/api/comments')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ issue: issueId, content: 'Visible comment' });
  assert.equal(ownComment.status, 201);
  await Comment.create([
    { issue: issueId, author: alice.user.id, content: 'Earlier', createdAt: new Date('2024-01-01T00:00:00.000Z') },
    { issue: issueId, author: alice.user.id, content: 'Later', createdAt: new Date('2030-01-01T00:00:00.000Z') },
  ]);
  const ownRead = await request(app)
    .get(`/api/comments?issueId=${issueId}`)
    .set('Cookie', cookieHeader(alice.cookies));
  assert.equal(ownRead.status, 200);
  assert.deepEqual(ownRead.body.data.map((item) => item.content), ['Earlier', 'Visible comment', 'Later']);
  assert.equal((await request(app).get('/api/comments?issueId=bad').set('Cookie', cookieHeader(alice.cookies))).status, 400);
});

test('unknown API route -> 404 consistent shape', async () => {
  const res = await request(app).get('/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.success, false);
});
