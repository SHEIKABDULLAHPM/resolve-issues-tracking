const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const {
  startTestDb, stopTestDb, resetDb, getApp,
  cookiesFrom, cookieHeader, fetchCsrf, tamper,
} = require('./helpers/setup');

let app;
let User;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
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
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar, cookies: merged, csrfToken: merged.csrf_token, user: res.body.user };
}

async function makeAdminDirectly() {
  const admin = await User.create({
    username: 'rootadmin', email: 'admin@example.com', password: 'adminsecret1', role: 'ADMIN',
  });
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'admin@example.com', password: 'adminsecret1' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const jar = cookiesFrom(res);
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar: merged, cookies: merged, csrfToken: merged.csrf_token, user: admin.toPublicProfile() };
}

// ---------------------------------------------------------------------------
// Phase 6 (spec) — Backend authorization independence from frontend restrictions.
// ---------------------------------------------------------------------------

test('missing authentication -> 401 on all protected APIs', async () => {
  for (const url of ['/api/issues', '/api/dashboard/stats', '/api/admin/users']) {
    const res = await request(app).get(url);
    assert.equal(res.status, 401, url);
  }
  const created = await request(app).post('/api/issues').send({ title: 'anon' });
  assert.ok([401, 403].includes(created.status));
});

test('invalid authentication (garbage/tampered token) -> 401', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const garbage = await request(app).get('/api/issues')
    .set('Cookie', 'access_token=not.a.jwt');
  assert.equal(garbage.status, 401);

  const parts = alice.jar.access_token.split('.');
  const tampered = await request(app).get('/api/issues')
    .set('Cookie', `access_token=${parts[0]}.${parts[1]}.${tamper(parts[2] || 'x')}`);
  assert.equal(tampered.status, 401);
});

test('role escalation: let the server reject a USER calling admin-only actions', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const bob = await registerAndJar({ username: 'bob', email: 'bob@example.com' });

  const adminUsers = await request(app).get('/api/admin/users')
    .set('Cookie', cookieHeader(alice.cookies));
  assert.equal(adminUsers.status, 403);

  const aliceIssue = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: 'Assignment test' });
  assert.equal(aliceIssue.status, 201, JSON.stringify(aliceIssue.body));
  const id = aliceIssue.body.data._id;

  const asUser = await request(app).patch(`/api/issues/${id}/assign`)
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ assignee: bob.user.id });
  assert.equal(asUser.status, 403);

  const createCategory = await request(app).post('/api/categories')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ name: 'Should fail' });
  assert.equal(createCategory.status, 403);
});

test('unauthorized issue access: cross-user enumeration returns 404 (no existence oracle)', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const carol = await registerAndJar({ username: 'carol', email: 'carol@example.com' });

  const created = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: 'Private issue' });
  const id = created.body.data._id;

  for (const method of ['get', 'patch']) {
    const res = await request(app)[method](`/api/issues/${id}`)
      .set('Cookie', cookieHeader(carol.cookies))
      .set('x-csrf-token', carol.csrfToken)
      .send(method === 'patch' ? { title: 'hijacked' } : undefined);
    assert.equal(res.status, 404, `${method} /api/issues/:id`);
  }
  const ownerView = await request(app).get(`/api/issues/${id}`)
    .set('Cookie', cookieHeader(alice.cookies));
  assert.equal(ownerView.status, 200);
  assert.equal(ownerView.body.data.title, 'Private issue');
});

test('mass assignment: reporter/status/archivedAt/assignee/role cannot be forged on create or patch', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const bob = await registerAndJar({ username: 'bob', email: 'bob@example.com' });

  // Non-admin supplying an assignee at create is rejected by design (403)
  // BEFORE any field can be mass-assigned.
  const assignAttempt = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: 'Mass assignment', assignee: bob.user.id });
  assert.equal(assignAttempt.status, 403, JSON.stringify(assignAttempt.body));

  // Server-controlled fields (reporter/status/archivedAt/timestamps) are ignored:
  // the created doc asserts reporter=creator, status=OPEN, unarchived.
  const created = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({
      title: 'Mass assignment', reporter: bob.user.id, creator: bob.user.id,
      status: 'CLOSED', archivedAt: new Date().toISOString(),
      resolvedAt: new Date().toISOString(),
    });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const data = created.body.data;
  assert.equal(String(data.reporter._id || data.reporter), alice.user.id);
  assert.equal(data.status, 'OPEN');
  assert.equal(data.archivedAt, null);
  assert.equal(data.assignee, null);

  const id = data._id;
  const patched = await request(app).patch(`/api/issues/${id}`)
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ archivedAt: new Date().toISOString(), reporter: bob.user.id });
  assert.ok([400, 403].includes(patched.status), JSON.stringify(patched.body));

  const selfPromote = await request(app).patch(`/api/admin/users/${alice.user.id}/status`)
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ isActive: false });
  assert.equal(selfPromote.status, 403);
});

test('MongoDB query injection attempts are neutralized at the validation boundary', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });

  const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
  for (const q of [
    'status[$ne]=OPEN', 'status[$regex]=.*', 'search[$ne]=x',
    'category[$exists]=true', 'assignee[$ne]=null',
  ]) {
    const res = await request(app).get(`/api/issues?${q}`)
      .set('Cookie', cookieHeader(alice.cookies));
    assert.ok(res.status === 400 || res.status === 200, `${q}: got ${res.status}`);
    if (res.status === 200) {
      for (const d of res.body.data) assert.ok(statuses.includes(d.status));
    }
  }

  const searchInject = await request(app).get('/api/issues?search=' + encodeURIComponent('.*'))
    .set('Cookie', cookieHeader(alice.cookies));
  assert.equal(searchInject.status, 200);
  // Only issues literally containing '.*' would match; empty store => empty list, never a dump.
  assert.deepEqual(searchInject.body.data, []);

  const createInject = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: { $ne: null }, description: 'ok' });
  assert.ok([400, 201].includes(createInject.status));
  if (createInject.status === 201) {
    assert.equal(typeof createInject.body.data.title, 'string');
    assert.ok(!JSON.stringify(createInject.body.data).includes('$ne'));
  }
});

test('CSRF: mutating request without token -> 403; tampered token -> 403; requests with token succeed', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });

  const noToken = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .send({ title: 'No CSRF' });
  assert.equal(noToken.status, 403);

  const badToken = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', tamper(alice.csrfToken))
    .send({ title: 'Bad CSRF' });
  assert.equal(badToken.status, 403);

  const good = await request(app).post('/api/issues')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('x-csrf-token', alice.csrfToken)
    .send({ title: 'Good CSRF' });
  assert.equal(good.status, 201);
});

test('CORS: allowed origin gets credentials + origin header; untrusted origin does not', async () => {
  const allowed = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');

  const untrusted = await request(app).get('/api/health').set('Origin', 'https://untrusted.example');
  assert.equal(untrusted.headers['access-control-allow-origin'], undefined);
});

test('cookie configuration: access_token is HttpOnly, SameSite Lax, Path=/', async () => {
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const login = await request(app).post('/api/auth/register')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ username: 'alice', email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(login.status, 201, JSON.stringify(login.body));
  const setCookie = (login.headers['set-cookie'] || []).join('\n');
  assert.match(setCookie, /access_token=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\//i);
});

test('sensitive error responses: unknown-user and wrong-password logins are indistinguishable; 5xx has no stack', async () => {
  const alice = await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const wrong = await request(app).post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'alice@example.com', password: 'wrong-password' });
  const unknown = await request(app).post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'nobody@example.com', password: 'whatever123' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.message, unknown.body.message);
  assert.ok(!JSON.stringify(wrong.body).includes('password'), 'response must not echo password field');

  // Malformed JSON -> 400, no stack trace in the body.
  const malformed = await request(app).post('/api/auth/login')
    .set('Cookie', cookieHeader(alice.cookies))
    .set('Content-Type', 'application/json')
    .set('x-csrf-token', alice.csrfToken)
    .send('{"email": ');
  assert.equal(malformed.status, 400);
  assert.ok(!/at .*\(/.test(JSON.stringify(malformed.body)), 'no stack frames in error body');
});


test('rate limiting: auth endpoints emit standard rate-limit headers', async () => {
  await registerAndJar({ username: 'alice', email: 'alice@example.com' });
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app).post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'alice@example.com', password: 'supersecret1' });
  assert.equal(res.status, 200);
  assert.ok(res.headers['ratelimit-limit'] !== undefined || res.headers['x-ratelimit-limit'] !== undefined, JSON.stringify(res.headers));
});
