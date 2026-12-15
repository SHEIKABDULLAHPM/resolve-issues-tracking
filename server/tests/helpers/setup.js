/**
 * Shared test bootstrap. MUST set env BEFORE requiring the app/env module,
 * because config/env.js validates and exits at require time. Each test file
 * requires this helper first, then the app.
 *
 * Uses mongodb-memory-server for a real (isolated, ephemeral) MongoDB —
 * one instance per test FILE process (node --test runs files in separate
 * processes), collections wiped between tests via resetDb().
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret-that-is-at-least-32-chars-long!!';
process.env.JWT_EXPIRES_IN = '7d';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
delete process.env.COOKIE_SAMESITE;
delete process.env.COOKIE_DOMAIN;
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/resolveiq-test-placeholder';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod = null;
let app = null;

/** Start a single-node memory Mongo (default; matches Phase-3 suites). */
async function startTestDb() {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  process.env.MONGO_URI = uri;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  // Ensure unique indexes exist before any test writes.
  const User = require('../../src/models/user.model');
  await User.init();
  // Phase-4 collections: build all indexes (unique category name, text, …).
  for (const name of ['category.model', 'issue.model', 'activity.model', 'auditLog.model']) {
    try { await require(`../../src/models/${name}`).init(); } catch { /* model may not exist yet */ }
  }
  return uri;
}

/** Start a single-member replica-set memory Mongo (transaction-capable). */
async function startTestDbReplSet() {
  const { MongoMemoryReplSet } = require('mongodb-memory-server');
  mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = mongod.getUri();
  process.env.MONGO_URI = uri;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const User = require('../../src/models/user.model');
  await User.init();
  for (const name of ['category.model', 'issue.model', 'activity.model', 'auditLog.model']) {
    try { await require(`../../src/models/${name}`).init(); } catch { /* noop */ }
  }
  return uri;
}

async function stopTestDb() {
  try { await mongoose.disconnect(); } catch { /* noop */ }
  if (mongod) { try { await mongod.stop(); } catch { /* noop */ } mongod = null; }
}

async function resetDb() {
  const collections = await mongoose.connection.db.collections();
  for (const c of collections) {
    // Keep system.indexes etc.; deleteMany on data collections only.
    if (!c.collectionName.startsWith('system.')) {
      await c.deleteMany({});
    }
  }
}

function getApp() {
  if (!app) app = require('../../app');
  return app;
}

/** Parse a response's Set-Cookie headers into a{name: value} map (first pair). */
function cookiesFrom(res) {
  const raw = res.headers['set-cookie'] || [];
  const map = {};
  for (const line of raw) {
    const pair = line.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) map[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return map;
}

function cookieHeader(map) {
  return Object.entries(map).map(([k, v]) => `${k}=${v}`).join('; ');
}

/**
 * Browser-like flow helper: fetch a CSRF token (anon subject) and return
 * { cookieMap, csrfToken } seeded from the response, ready to merge into a
 * request agent's cookies for register/login calls.
 */
async function fetchCsrf(request, appInstance, extraCookies = {}) {
  let req = request(appInstance).get('/api/auth/csrf-token');
  const existing = cookieHeader(extraCookies);
  if (existing) req = req.set('Cookie', existing);
  const res = await req;
  const map = cookiesFrom(res);
  return { res, cookies: { ...extraCookies, ...map }, csrfToken: map.csrf_token || res.body?.csrfToken };
}

function tamper(value) {
  if (!value) return 'tampered.invalid';
  const i = value.length - 1;
  const replacement = value[i] === 'a' ? 'b' : 'a';
  return value.slice(0, i) + replacement;
}

module.exports = {
  startTestDb, startTestDbReplSet, stopTestDb, resetDb, getApp,
  cookiesFrom, cookieHeader, fetchCsrf, tamper,
};
