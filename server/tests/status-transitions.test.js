const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, authed } = require('./helpers/session');

let app;
let User;
let Issue;
let Activity;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
  Activity = require('../src/models/activity.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

async function setupAssignedIssue() {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);
  const created = await authed(app, alice).post('/api/issues', { title: 'Lifecycle' });
  await authed(app, admin).patch(`/api/issues/${created.body.data._id}/assign`, { assignee: bob.user.id });
  return { alice, bob, admin, id: created.body.data._id };
}

test('valid chain OPEN→IN_PROGRESS→RESOLVED→CLOSED sets resolvedAt/closedAt + activity', async () => {
  const { bob, id } = await setupAssignedIssue();
  const asBob = authed(app, bob);

  const step1 = await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  assert.equal(step1.status, 200, JSON.stringify(step1.body));
  assert.equal(step1.body.data.status, 'IN_PROGRESS');
  assert.equal(step1.body.data.resolvedAt, null);

  const step2 = await asBob.patch(`/api/issues/${id}/status`, { status: 'RESOLVED' });
  assert.equal(step2.status, 200);
  assert.ok(step2.body.data.resolvedAt, 'resolvedAt set');

  const step3 = await asBob.patch(`/api/issues/${id}/status`, { status: 'CLOSED' });
  assert.equal(step3.status, 200);
  assert.ok(step3.body.data.closedAt, 'closedAt set');
  assert.ok(step3.body.data.resolvedAt, 'resolvedAt retained on close');

  const history = await Activity.find({ issue: id, action: 'STATUS_CHANGED' }).sort({ createdAt: 1 });
  assert.equal(history.length, 3);
  assert.deepEqual(
    history.map((a) => [a.changes[0].from, a.changes[0].to]),
    [['OPEN', 'IN_PROGRESS'], ['IN_PROGRESS', 'RESOLVED'], ['RESOLVED', 'CLOSED']]
  );
});

test('RESOLVED→IN_PROGRESS clears resolvedAt', async () => {
  const { bob, id } = await setupAssignedIssue();
  const asBob = authed(app, bob);
  await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  await asBob.patch(`/api/issues/${id}/status`, { status: 'RESOLVED' });
  const back = await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  assert.equal(back.status, 200);
  assert.equal(back.body.data.resolvedAt, null);
});

test('invalid transitions rejected (OPEN→RESOLVED, OPEN→CLOSED, IN_PROGRESS→CLOSED, same-status, CLOSED→IN_PROGRESS)', async () => {
  const { bob, admin, id } = await setupAssignedIssue();
  const asBob = authed(app, bob);
  const asAdmin = authed(app, admin);

  for (const to of ['RESOLVED', 'CLOSED', 'OPEN']) {
    const res = await asBob.patch(`/api/issues/${id}/status`, { status: to });
    assert.equal(res.status, 400, `OPEN→${to} expected 400 got ${res.status}`);
  }
  await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  assert.equal((await asBob.patch(`/api/issues/${id}/status`, { status: 'CLOSED' })).status, 400);
  assert.equal((await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' })).status, 400);
  await asBob.patch(`/api/issues/${id}/status`, { status: 'RESOLVED' });
  await asBob.patch(`/api/issues/${id}/status`, { status: 'CLOSED' });
  // Even ADMIN cannot do CLOSED→IN_PROGRESS (only CLOSED→OPEN).
  assert.equal((await asAdmin.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' })).status, 400);
  assert.equal((await Issue.findById(id)).status, 'CLOSED', 'no invalid transition persisted');
});

test('CLOSED→OPEN: USER 403, ADMIN 200 and clears closedAt/resolvedAt', async () => {
  const { bob, admin, id } = await setupAssignedIssue();
  const asBob = authed(app, bob);
  const asAdmin = authed(app, admin);
  await asBob.patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  await asBob.patch(`/api/issues/${id}/status`, { status: 'RESOLVED' });
  await asBob.patch(`/api/issues/${id}/status`, { status: 'CLOSED' });

  assert.equal((await asBob.patch(`/api/issues/${id}/status`, { status: 'OPEN' })).status, 403);

  const reopened = await asAdmin.patch(`/api/issues/${id}/status`, { status: 'OPEN' });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  assert.equal(reopened.body.data.status, 'OPEN');
  assert.equal(reopened.body.data.closedAt, null);
  assert.equal(reopened.body.data.resolvedAt, null);
});

test('status: creator (not assignee) -> 403; stranger -> 404; invalid enum -> 400', async () => {
  const { alice, bob, id: issueId } = await setupAssignedIssue();
  const id = issueId;
  const carol = await registerSession(app, { username: 'carol', email: 'carol@example.com' });

  assert.equal((await authed(app, alice).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' })).status, 403);
  assert.equal((await authed(app, carol).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' })).status, 404);
  assert.equal((await authed(app, bob).patch(`/api/issues/${id}/status`, { status: 'BOGUS' })).status, 400);
});

test('status on archived issue -> 400', async () => {
  const { admin, id } = await setupAssignedIssue();
  await authed(app, admin).patch(`/api/issues/${id}/archive`);
  const res = await authed(app, admin).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  assert.equal(res.status, 400);
});

test('lowercase status input accepted and stored canonical', async () => {
  const { bob, id } = await setupAssignedIssue();
  const res = await authed(app, bob).patch(`/api/issues/${id}/status`, { status: 'in-progress' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'IN_PROGRESS');
});
