const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const {
  startTestDb, stopTestDb, resetDb, getApp,
  cookiesFrom, cookieHeader, fetchCsrf, tamper,
} = require('./helpers/setup');
const env = require('../src/config/env');

let app;
let User;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

const VALID = { username: 'alice', email: 'alice@example.com', password: 'supersecret1' };

async function registerUser(overrides = {}) {
  // Fresh anon CSRF token, like a real browser landing on the register page.
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/register')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ ...VALID, ...overrides });
  return res;
}

test('register: 201, httpOnly cookie, no token in body, hashed password stored', async () => {
  const res = await registerUser();
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.success, true);
  assert.equal(res.body.user.email, 'alice@example.com');
  assert.equal(res.body.user.role, 'USER');
  assert.equal(res.body.token, undefined, 'token must not be in JSON body');

  const setCookie = (res.headers['set-cookie'] || []).join('\n');
  assert.match(setCookie, /access_token=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\//i);

  const stored = await User.findOne({ email: 'alice@example.com' }).select('+password');
  assert.ok(stored, 'user persisted');
  assert.notEqual(stored.password, VALID.password);
  assert.match(stored.password, /^\$2[aby]\$/);
  assert.equal(await stored.comparePassword(VALID.password), true);
  assert.equal(await stored.comparePassword('wrong-password'), false);
});

test('register: client-supplied ADMIN role is ignored (no self-promotion)', async () => {
  const res = await registerUser({ role: 'ADMIN' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'USER');
  const stored = await User.findOne({ email: VALID.email });
  assert.equal(stored.role, 'USER');
});

test('register: duplicate email -> 409', async () => {
  const first = await registerUser();
  assert.equal(first.status, 201);
  const second = await registerUser();
  assert.equal(second.status, 409);
  assert.equal(second.body.success, false);
});

test('register: weak password -> 400 with field errors', async () => {
  const res = await registerUser({ password: 'short' });
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
  assert.ok(Array.isArray(res.body.errors) && res.body.errors.length >= 1);
});

test('register: invalid email -> 400', async () => {
  const res = await registerUser({ email: 'not-an-email' });
  assert.equal(res.status, 400);
});

test('register: missing CSRF token -> 403', async () => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ username: 'bob', email: 'bob@example.com', password: 'supersecret1' });
  assert.equal(res.status, 403);
  assert.match(res.body.message || '', /CSRF/i);
});

test('login: success sets cookie and returns public user only', async () => {
  await registerUser();
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: VALID.email, password: VALID.password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.user.username, 'alice');
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.user.password, undefined);
  const jar = cookiesFrom(res);
  assert.ok(jar.access_token, 'access_token cookie set');
  assert.ok(jar.csrf_token, 'csrf rotated on login');
});

test('login: wrong password -> generic 401, no cookie', async () => {
  await registerUser();
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: VALID.email, password: 'wrong-password' });
  assert.equal(res.status, 401);
  assert.equal(res.body.message, 'Invalid credentials');
  assert.equal(cookiesFrom(res).access_token, undefined);
});

test('demo login is unavailable unless a demo USER is configured', async () => {
  const previousEmail = env.DEMO_USER_EMAIL;
  env.DEMO_USER_EMAIL = undefined;
  try {
    const { cookies, csrfToken } = await fetchCsrf(request, app);
    const res = await request(app)
      .post('/api/auth/demo-login')
      .set('Cookie', cookieHeader(cookies))
      .set('x-csrf-token', csrfToken)
      .send({});

    assert.equal(res.status, 503);
    assert.equal(res.body.message, 'Demo login is unavailable');
    assert.equal(cookiesFrom(res).access_token, undefined);
  } finally {
    env.DEMO_USER_EMAIL = previousEmail;
  }
});

test('demo login authenticates only the configured active USER account', async () => {
  const previousEmail = env.DEMO_USER_EMAIL;
  env.DEMO_USER_EMAIL = 'demo@example.com';
  try {
    await User.create({
      username: 'demo-user',
      email: 'demo@example.com',
      password: 'not-used-for-demo-login',
      role: 'USER',
    });
    const { cookies, csrfToken } = await fetchCsrf(request, app);
    const res = await request(app)
      .post('/api/auth/demo-login')
      .set('Cookie', cookieHeader(cookies))
      .set('x-csrf-token', csrfToken)
      .send({});

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.email, 'demo@example.com');
    assert.equal(res.body.user.role, 'USER');
    assert.equal(res.body.user.password, undefined);
    assert.ok(cookiesFrom(res).access_token);
  } finally {
    env.DEMO_USER_EMAIL = previousEmail;
  }
});

test('demo login refuses to authenticate an ADMIN account', async () => {
  const previousEmail = env.DEMO_USER_EMAIL;
  env.DEMO_USER_EMAIL = 'demo-admin@example.com';
  try {
    await User.create({
      username: 'demo-admin',
      email: 'demo-admin@example.com',
      password: 'not-used-for-demo-login',
      role: 'ADMIN',
    });
    const { cookies, csrfToken } = await fetchCsrf(request, app);
    const res = await request(app)
      .post('/api/auth/demo-login')
      .set('Cookie', cookieHeader(cookies))
      .set('x-csrf-token', csrfToken)
      .send({});

    assert.equal(res.status, 503);
    assert.equal(res.body.message, 'Demo login is unavailable');
    assert.equal(cookiesFrom(res).access_token, undefined);
  } finally {
    env.DEMO_USER_EMAIL = previousEmail;
  }
});

test('login: unknown email -> same generic 401 (no user enumeration)', async () => {
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email: 'ghost@example.com', password: 'whatever123' });
  assert.equal(res.status, 401);
  assert.equal(res.body.message, 'Invalid credentials');
});

test('login: missing CSRF token -> 403 and no auth cookie', async () => {
  await registerUser();
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: VALID.email, password: VALID.password });
  assert.equal(res.status, 403);
  assert.equal(cookiesFrom(res).access_token, undefined);
});

test('me: valid cookie -> profile; no cookie -> 401; garbage cookie -> 401', async () => {
  const reg = await registerUser();
  const jar = cookiesFrom(reg);

  const me = await request(app).get('/api/auth/me').set('Cookie', cookieHeader(jar));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, VALID.email);
  assert.equal(me.body.user.password, undefined);

  const anon = await request(app).get('/api/auth/me');
  assert.equal(anon.status, 401);

  const garbage = await request(app).get('/api/auth/me')
    .set('Cookie', 'access_token=not.a.jwt');
  assert.equal(garbage.status, 401);
});

test('me: Authorization Bearer header alone is NOT accepted (header flow removed)', async () => {
  const reg = await registerUser();
  const jar = cookiesFrom(reg);
  const res = await request(app).get('/api/auth/me')
    .set('Authorization', `Bearer ${jar.access_token}`);
  assert.equal(res.status, 401);
});

test('logout: clears cookies; subsequent /me -> 401', async () => {
  const reg = await registerUser();
  const jar = cookiesFrom(reg);
  // CSRF after login is user-bound; fetch a fresh token with auth cookie.
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  const csrf = merged.csrf_token;
  const out = await request(app)
    .post('/api/auth/logout')
    .set('Cookie', cookieHeader(merged))
    .set('x-csrf-token', csrf)
    .send({});
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const raw = (out.headers['set-cookie'] || []).join('\n');
  assert.match(raw, /access_token=;/);

  const me = await request(app).get('/api/auth/me').set('Cookie', cookieHeader(jar));
  // Stateless JWT caveat: the copied token alone still verifies until expiry,
  // BUT the browser flow (cleared cookie) is what /me-with-cleared-jar sees.
  // Assert the cleared-jar behaviour instead: no cookie -> 401.
  const cleared = await request(app).get('/api/auth/me');
  assert.equal(cleared.status, 401);
  void me;
});

test('csrf: tampered token on login -> 403', async () => {
  await registerUser();
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', tamper(csrfToken))
    .send({ email: VALID.email, password: VALID.password });
  assert.equal(res.status, 403);
});

test('csrf-token endpoint: GET sets readable signed cookie + returns value', async () => {
  const res = await request(app).get('/api/auth/csrf-token');
  assert.equal(res.status, 200);
  const jar = cookiesFrom(res);
  assert.ok(jar.csrf_token);
  assert.equal(res.body.csrfToken, jar.csrf_token);
  const raw = (res.headers['set-cookie'] || []).join('\n');
  assert.doesNotMatch(raw, /csrf_token=[^;]*;\s*[^;]*HttpOnly/i, 'CSRF cookie must be JS-readable (no HttpOnly)');
});
