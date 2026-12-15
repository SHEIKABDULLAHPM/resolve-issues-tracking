/**
 * Shared session helpers for Phase-4 suites: register/login users and
 * admins through the REAL HTTP cookie+CSRF flow, returning cookie jars
 * ready for authenticated calls. Each helper asserts its own success so
 * failures point at auth setup, not the feature under test.
 */
const assert = require('node:assert/strict');
const request = require('supertest');
const { cookiesFrom, cookieHeader, fetchCsrf } = require('./setup');

async function registerSession(app, { username, email, password = 'supersecret1' }) {
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/register')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ username, email, password });
  assert.equal(res.status, 201, `register ${email}: ${JSON.stringify(res.body)}`);
  const jar = cookiesFrom(res);
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar, cookies: merged, csrfToken: merged.csrf_token, user: res.body.user };
}

async function loginSession(app, { email, password = 'supersecret1' }) {
  const { cookies, csrfToken } = await fetchCsrf(request, app);
  const res = await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookieHeader(cookies))
    .set('x-csrf-token', csrfToken)
    .send({ email, password });
  assert.equal(res.status, 200, `login ${email}: ${JSON.stringify(res.body)}`);
  const jar = cookiesFrom(res);
  const { cookies: merged } = await fetchCsrf(request, app, jar);
  return { jar, cookies: merged, csrfToken: merged.csrf_token, user: res.body.user };
}

async function makeAdminSession(app, User) {
  const admin = await User.create({
    username: 'rootadmin', email: 'admin@example.com', password: 'adminsecret1', role: 'ADMIN',
  });
  const session = await loginSession(app, { email: 'admin@example.com', password: 'adminsecret1' });
  return { ...session, adminDoc: admin };
}

/** Create a category as ADMIN; returns the category doc. */
async function makeCategory(app, adminSession, name = 'Backend') {
  const res = await request(app)
    .post('/api/categories')
    .set('Cookie', cookieHeader(adminSession.cookies))
    .set('x-csrf-token', adminSession.csrfToken)
    .send({ name, description: `${name} issues` });
  assert.equal(res.status, 201, `create category ${name}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/** Convenience authenticated call builders bound to a session. */
function authed(app, session) {
  const withAuth = (req) => req.set('Cookie', cookieHeader(session.cookies));
  return {
    get: (url) => withAuth(request(app).get(url)),
    post: (url, body) => withAuth(request(app).post(url)).set('x-csrf-token', session.csrfToken).send(body),
    patch: (url, body) => withAuth(request(app).patch(url)).set('x-csrf-token', session.csrfToken).send(body ?? {}),
    del: (url) => withAuth(request(app).delete(url)).set('x-csrf-token', session.csrfToken),
  };
}

module.exports = { registerSession, loginSession, makeAdminSession, makeCategory, authed };
