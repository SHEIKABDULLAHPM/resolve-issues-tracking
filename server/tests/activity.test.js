const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, makeCategory, authed } = require('./helpers/session');

let app;
let User;
let Activity;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Activity = require('../src/models/activity.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

async function buildHistory() {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);
  const catA = await makeCategory(app, admin, 'Backend');
  const catB = await makeCategory(app, admin, 'Frontend');

  const created = await authed(app, alice).post('/api/issues', {
    title: 'History issue', category: catA._id, priority: 'LOW',
  });
  const id = created.body.data._id;
  await authed(app, alice).patch(`/api/issues/${id}`, { title: 'History issue v2' });
  await authed(app, admin).patch(`/api/issues/${id}`, { priority: 'HIGH' });
  await authed(app, admin).patch(`/api/issues/${id}`, { category: catB._id });
  await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });
  await authed(app, bob).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  await authed(app, admin).patch(`/api/issues/${id}/archive`);
  await authed(app, admin).patch(`/api/issues/${id}/restore`);
  return { alice, bob, admin, id };
}

test('history records create/edit/priority/category/assign/status/archive/restore with actor + from/to', async () => {
  const { alice, bob, admin, id } = await buildHistory();

  const res = await authed(app, admin).get(`/api/issues/${id}/activity?limit=50`);
  assert.equal(res.status, 200, JSON.stringify(res.body));

  const byAction = {};
  for (const a of res.body.data) byAction[a.action] = a;

  const total = res.body.pagination.total;
  // 8 entries: CREATED, UPDATED(title), PRIORITY_CHANGED, CATEGORY_CHANGED,
  // ASSIGNED, STATUS_CHANGED, ARCHIVED, RESTORED (priority and category
  // are separate PATCHes so each gets its own primary-action record).
  assert.equal(total, 8, JSON.stringify(res.body.data.map((a) => a.action)));

  assert.equal(String(byAction.CREATED.actor._id || byAction.CREATED.actor), alice.user.id);
  const upd = res.body.data.find((a) => a.action === 'UPDATED');
  assert.ok(upd.changes.some((c) => c.field === 'title' && c.from === 'History issue' && c.to === 'History issue v2'));
  assert.ok(byAction.PRIORITY_CHANGED.changes.some((c) => c.field === 'priority' && c.from === 'LOW' && c.to === 'HIGH'));
  assert.ok(byAction.CATEGORY_CHANGED.changes.some((c) => c.field === 'category'));
  assert.equal(String(byAction.ASSIGNED.actor._id || byAction.ASSIGNED.actor), String(admin.user.id));
  assert.ok(byAction.STATUS_CHANGED.changes.some((c) => c.from === 'OPEN' && c.to === 'IN_PROGRESS'));
  assert.equal(String(byAction.STATUS_CHANGED.actor._id || byAction.STATUS_CHANGED.actor), bob.user.id);
  assert.ok(byAction.ARCHIVED);
  assert.ok(byAction.RESTORED);
  // Every entry carries actor, issue linkage is implicit (endpoint-scoped), timestamps present.
  for (const a of res.body.data) {
    assert.ok(a.actor, 'actor populated');
    assert.ok(a.createdAt, 'timestamp present');
  }
});

test('activity pagination: page/limit + totals; newest first', async () => {
  const { admin, id } = await buildHistory();
  const page1 = await authed(app, admin).get(`/api/issues/${id}/activity?page=1&limit=3`);
  assert.equal(page1.body.data.length, 3);
  assert.equal(page1.body.pagination.totalPages, 3); // 8 items / 3 per page
  const page3 = await authed(app, admin).get(`/api/issues/${id}/activity?page=3&limit=3`);
  assert.equal(page3.body.data.length, 2, '8 items: pages are 3/3/2');
  assert.equal(page3.body.data[page3.body.data.length - 1].action, 'CREATED', 'oldest entry last (newest-first ordering)');
});

test('cross-user history access denied (404); creator/assignee/admin allowed', async () => {
  const { alice, bob, admin, id } = await buildHistory();
  const carol = await registerSession(app, { username: 'carol', email: 'carol@example.com' });
  assert.equal((await authed(app, carol).get(`/api/issues/${id}/activity`)).status, 404);
  assert.equal((await authed(app, alice).get(`/api/issues/${id}/activity`)).status, 200);
  assert.equal((await authed(app, bob).get(`/api/issues/${id}/activity`)).status, 200);
  assert.equal((await authed(app, admin).get(`/api/issues/${id}/activity`)).status, 200);
});

test('no endpoints exist to modify or delete activity records', async () => {
  const { admin, id } = await buildHistory();
  const first = (await Activity.findOne({ issue: id }).sort({ createdAt: 1 }));
  const request = require('supertest');
  const { cookieHeader } = require('./helpers/setup');
  for (const method of ['patch', 'put', 'delete']) {
    const req = request(app)[method](`/api/issues/${id}/activity/${first._id}`)
      .set('Cookie', cookieHeader(admin.cookies))
      .set('x-csrf-token', admin.csrfToken)
      .send({});
    const res = await req;
    assert.ok([404, 405].includes(res.status), `${method} activity sub-resource expected 404/405 got ${res.status}`);
  }
  assert.ok(await Activity.findById(first._id), 'record untouched');
});

test('activity is consistent with issue state (count matches mutations)', async () => {
  const { id } = await buildHistory();
  const count = await Activity.countDocuments({ issue: id });
  assert.equal(count, 8);
});
