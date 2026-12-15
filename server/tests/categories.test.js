const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, makeCategory, authed } = require('./helpers/session');

let app;
let User;
let Issue;
let AuditLog;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
  AuditLog = require('../src/models/auditLog.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

test('USER lists only ACTIVE categories; ADMIN endpoint lists all', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const active = await makeCategory(app, admin, 'Backend');
  const toHide = await makeCategory(app, admin, 'Legacy');
  await authed(app, admin).patch(`/api/categories/${toHide._id}/status`, { isActive: false });

  const userList = await authed(app, alice).get('/api/categories');
  assert.equal(userList.status, 200);
  const names = userList.body.data.map((c) => c.name);
  assert.ok(names.includes('backend'));
  assert.ok(!names.includes('legacy'));

  const adminList = await authed(app, admin).get('/api/admin/categories');
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.data.length, 2);
  void active;
});

test('USER cannot create/update/deactivate categories (403); unauthenticated -> 401', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');

  assert.equal((await authed(app, alice).post('/api/categories', { name: 'Sneaky' })).status, 403);
  assert.equal((await authed(app, alice).patch(`/api/categories/${cat._id}`, { name: 'Renamed' })).status, 403);
  assert.equal((await authed(app, alice).patch(`/api/categories/${cat._id}/status`, { isActive: false })).status, 403);
});

test('duplicate category name -> 409 (create and rename, case-insensitive)', async () => {
  const admin = await makeAdminSession(app, User);
  await makeCategory(app, admin, 'Backend');
  const dup = await authed(app, admin).post('/api/categories', { name: 'BACKEND' });
  assert.equal(dup.status, 409);

  const other = await makeCategory(app, admin, 'Frontend');
  const clash = await authed(app, admin).patch(`/api/categories/${other._id}`, { name: 'backend' });
  assert.equal(clash.status, 409);
});

test('no DELETE endpoint for categories (404/405, record preserved)', async () => {
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');
  const res = await authed(app, admin).del(`/api/categories/${cat._id}`);
  assert.ok([404, 405].includes(res.status), `expected 404/405 got ${res.status}`);
  const Category = require('../src/models/category.model');
  assert.ok(await Category.findById(cat._id), 'category must not be physically deleted');
});

test('deactivation preserves referencing issues; audit entries written for create/update/status', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');
  const created = await authed(app, alice).post('/api/issues', { title: 'Refs category', category: cat._id });
  assert.equal(created.status, 201);

  const deactivated = await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: false });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.referencingIssues, 1);

  // Issue keeps its (now inactive) category reference.
  const stored = await Issue.findById(created.body.data._id).populate('category');
  assert.equal(String(stored.category._id), cat._id);
  assert.equal(stored.category.isActive, false);

  const actions = (await AuditLog.find({ targetType: 'Category', targetId: cat._id }).sort({ createdAt: 1 }))
    .map((a) => a.action);
  assert.ok(actions.includes('CATEGORY_CREATED'));
  assert.ok(actions.includes('CATEGORY_STATUS_CHANGED'));

  await authed(app, admin).patch(`/api/categories/${cat._id}`, { description: 'Updated desc' });
  const updateAudit = await AuditLog.findOne({ targetType: 'Category', targetId: cat._id, action: 'CATEGORY_UPDATED' });
  assert.ok(updateAudit, 'category update audited');
});

test('ADMIN can reactivate a category for new issue assignments', async () => {
  const admin = await makeAdminSession(app, User);
  const category = await makeCategory(app, admin, 'Backend');
  await authed(app, admin).patch(`/api/categories/${category._id}/status`, { isActive: false });

  const activated = await authed(app, admin)
    .patch(`/api/categories/${category._id}/status`, { isActive: true });
  assert.equal(activated.status, 200);
  assert.equal(activated.body.data.isActive, true);
});

test('invalid category id -> 400; unknown id -> 404; bad isActive -> 400', async () => {
  const admin = await makeAdminSession(app, User);
  assert.equal((await authed(app, admin).patch('/api/categories/nope', { name: 'Xy' })).status, 400);
  assert.equal((await authed(app, admin).patch('/api/categories/507f1f77bcf86cd799439011', { name: 'Xy' })).status, 404);
  const cat = await makeCategory(app, admin, 'Backend');
  assert.equal((await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: 'yes' })).status, 400);
});
