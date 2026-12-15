const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, makeCategory, authed } = require('./helpers/session');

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

test('create: forces reporter + OPEN, applies defaults, writes CREATED activity', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const res = await authed(app, alice).post('/api/issues', {
    title: 'Cannot login', description: 'SSO broken', reporter: '507f1f77bcf86cd799439011',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.status, 'OPEN');
  assert.equal(res.body.data.priority, 'MEDIUM');
  assert.equal(String(res.body.data.reporter._id || res.body.data.reporter), alice.user.id);

  const activities = await Activity.find({ issue: res.body.data._id });
  assert.equal(activities.length, 1);
  assert.equal(activities[0].action, 'CREATED');
  assert.equal(String(activities[0].actor), alice.user.id);
});

test('create: lowercase priority normalized; invalid priority -> 400', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const ok = await authed(app, alice).post('/api/issues', { title: 'Urgent thing', priority: 'high' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.priority, 'HIGH');

  const bad = await authed(app, alice).post('/api/issues', { title: 'Urgent thing', priority: 'mega' });
  assert.equal(bad.status, 400);
});

test('create: missing/inactive category rejected; active accepted', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');
  await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: false });

  const inactive = await authed(app, alice).post('/api/issues', { title: 'Needs cat', category: cat._id });
  assert.equal(inactive.status, 400, JSON.stringify(inactive.body));

  const missing = await authed(app, alice).post('/api/issues', { title: 'Needs cat', category: '507f1f77bcf86cd799439011' });
  assert.equal(missing.status, 404);

  const goodCat = await makeCategory(app, admin, 'Frontend');
  const ok = await authed(app, alice).post('/api/issues', { title: 'Needs cat', category: goodCat._id });
  assert.equal(ok.status, 201);
  assert.equal(String(ok.body.data.category._id || ok.body.data.category), goodCat._id);
});

test('only ADMIN can assign, and assignees must exist and be active', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);

  const forbidden = await authed(app, alice).post('/api/issues', { title: 'For bob', assignee: bob.user.id });
  assert.equal(forbidden.status, 403);

  const toBob = await authed(app, alice).post('/api/issues', { title: 'For bob' });
  assert.equal(toBob.status, 201);
  const assigned = await authed(app, admin).patch(`/api/issues/${toBob.body.data._id}/assign`, { assignee: bob.user.id });
  assert.equal(assigned.status, 200);

  const missing = await authed(app, admin).patch(`/api/issues/${toBob.body.data._id}/assign`, { assignee: '507f1f77bcf86cd799439011' });
  assert.equal(missing.status, 400);

  await User.findByIdAndUpdate(bob.user.id, { isActive: false });
  const toInactive = await authed(app, admin).patch(`/api/issues/${toBob.body.data._id}/assign`, { assignee: bob.user.id });
  assert.equal(toInactive.status, 400);
  assert.match(toInactive.body.message, /inactive/i);
});

test('retrieval visibility: creator/assignee/admin see issue; stranger gets 404', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const carol = await registerSession(app, { username: 'carol', email: 'carol@example.com' });
  const admin = await makeAdminSession(app, User);

  const created = await authed(app, alice).post('/api/issues', { title: 'Private bug' });
  const id = created.body.data._id;
  await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });

  assert.equal((await authed(app, alice).get(`/api/issues/${id}`)).status, 200);
  assert.equal((await authed(app, bob).get(`/api/issues/${id}`)).status, 200);
  assert.equal((await authed(app, admin).get(`/api/issues/${id}`)).status, 200);
  assert.equal((await authed(app, carol).get(`/api/issues/${id}`)).status, 404);

  // List scoping: carol sees none of alice's; bob sees the assigned one.
  const carolList = await authed(app, carol).get('/api/issues');
  assert.equal(carolList.body.data.length, 0);
  const bobList = await authed(app, bob).get('/api/issues');
  assert.equal(bobList.body.data.length, 1);
});

test('edit permissions: creator title/desc/category OK; priority/status/assignee -> 403 with field named', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const created = await authed(app, alice).post('/api/issues', { title: 'Editable', description: 'v1' });
  const id = created.body.data._id;

  const ok = await authed(app, alice).patch(`/api/issues/${id}`, { title: 'Editable v2', description: 'v2' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.data.title, 'Editable v2');

  // Field-level rejections: each forbidden field must be named in the 403.
  for (const [bad, field] of [
    [{ priority: 'HIGH' }, 'priority'],
    [{ status: 'IN_PROGRESS' }, 'status'],
    [{ assignee: bob.user.id }, 'assignee'],
    [{ assignedTo: bob.user.id }, 'assignedTo'],
  ]) {
    const res = await authed(app, alice).patch(`/api/issues/${id}`, bad);
    assert.equal(res.status, 403, `expected 403 for ${JSON.stringify(bad)} got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.match(res.body.message, new RegExp(field), `403 must name the forbidden field "${field}"`);
  }

  // Identity/timestamp fields are explicitly rejected at the API boundary.
  const reporterPatch = await authed(app, alice).patch(`/api/issues/${id}`, { reporter: bob.user.id });
  assert.equal(reporterPatch.status, 403);
  const issueService = require('../src/services/issue.service');
  await assert.rejects(
    () => issueService.updateIssue(alice.user, id, { reporter: bob.user.id }),
    (err) => err.statusCode === 403 && /reporter/.test(err.message)
  );
  await assert.rejects(
    () => issueService.updateIssue(alice.user, id, { resolvedAt: new Date() }),
    (err) => err.statusCode === 403 && /resolvedAt/.test(err.message)
  );

  // And nothing actually changed:
  const stored = await Issue.findById(id);
  assert.equal(stored.priority, 'MEDIUM');
  assert.equal(stored.status, 'OPEN');
  assert.equal(stored.assignee, null);
  assert.equal(String(stored.reporter), alice.user.id);
});

test('edit: assignee cannot edit fields (403); admin can edit priority', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);
  const created = await authed(app, alice).post('/api/issues', { title: 'Assigned bug' });
  const id = created.body.data._id;
  await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });

  const asAssignee = await authed(app, bob).patch(`/api/issues/${id}`, { title: 'Hijacked' });
  assert.equal(asAssignee.status, 403);

  const asAdmin = await authed(app, admin).patch(`/api/issues/${id}`, { priority: 'CRITICAL', title: 'Admin retitle' });
  assert.equal(asAdmin.status, 200, JSON.stringify(asAdmin.body));
  assert.equal(asAdmin.body.data.priority, 'CRITICAL');

  const prioActivity = await Activity.findOne({ issue: id, action: 'PRIORITY_CHANGED' });
  assert.ok(prioActivity, 'priority change recorded');
  // Mongoose subdocuments: normalize to plain objects before comparing.
  // The admin PATCH also retitled the issue, and updateIssue records the
  // FULL diff under the primary action — assert priority is in there.
  const plainChanges = prioActivity.changes.map((c) => ({ field: c.field, from: c.from, to: c.to }));
  assert.ok(
    plainChanges.some((c) => c.field === 'priority' && c.from === 'MEDIUM' && c.to === 'CRITICAL'),
    `priority diff recorded, got ${JSON.stringify(plainChanges)}`
  );
});

test('edit: creator loses edit rights once assigned or no longer OPEN', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);
  const created = await authed(app, alice).post('/api/issues', { title: 'Will be assigned' });
  await authed(app, admin).patch(`/api/issues/${created.body.data._id}/assign`, { assignee: bob.user.id });
  const res = await authed(app, alice).patch(`/api/issues/${created.body.data._id}`, { title: 'Nope' });
  assert.equal(res.status, 403);
});

test('assignment: admin assigns/reassigns/unassigns with activity; user assign -> 403', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const carol = await registerSession(app, { username: 'carol', email: 'carol@example.com' });
  const admin = await makeAdminSession(app, User);
  const created = await authed(app, alice).post('/api/issues', { title: 'Assign me' });
  const id = created.body.data._id;

  assert.equal((await authed(app, alice).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id })).status, 403);

  const first = await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: bob.user.id });
  assert.equal(first.status, 200);
  assert.equal(String(first.body.data.assignee._id || first.body.data.assignee), bob.user.id);

  const createdAssigned = await authed(app, admin).post('/api/issues', {
    title: 'Admin assigned at creation', assignee: bob.user.id,
  });
  assert.equal(createdAssigned.status, 201);
  const initialAssignmentActivity = await Activity.find({
    issue: createdAssigned.body.data._id,
    action: 'ASSIGNED',
  });
  assert.equal(initialAssignmentActivity.length, 1);
  assert.equal(initialAssignmentActivity[0].changes[0].from, null);
  assert.equal(initialAssignmentActivity[0].changes[0].to, bob.user.id);

  const second = await authed(app, admin).patch(`/api/issues/${id}/assign`, { assignee: carol.user.id });
  assert.equal(second.status, 200);

  const request = require('supertest');
  const { cookieHeader } = require('./helpers/setup');
  // Explicit null unassign: send raw body (authed().patch sends via supertest .send,
  // which preserves null) — assert with a direct request to avoid helper quirks.
  const unassigned = await request(app)
    .patch(`/api/issues/${id}/assign`)
    .set('Cookie', cookieHeader(admin.cookies))
    .set('x-csrf-token', admin.csrfToken)
    .send({ assignee: null });
  assert.equal(unassigned.status, 200, JSON.stringify(unassigned.body));
  assert.equal(unassigned.body.data.assignee, null);

  const actions = (await Activity.find({ issue: id }).sort({ createdAt: 1 })).map((a) => a.action);
  assert.ok(actions.includes('ASSIGNED'));
  assert.ok(actions.includes('REASSIGNED'));
});

test('archive: creator own OPEN unassigned OK; assigned -> 403; admin any; DELETE aliases archive', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);

  const own = await authed(app, alice).post('/api/issues', { title: 'Archive own' });
  const archived = await authed(app, alice).patch(`/api/issues/${own.body.data._id}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.ok(archived.body.data.archivedAt);
  // Soft: document still in DB.
  assert.ok(await Issue.findById(own.body.data._id));
  // Invisible to creator now.
  assert.equal((await authed(app, alice).get(`/api/issues/${own.body.data._id}`)).status, 404);

  const assigned = await authed(app, alice).post('/api/issues', { title: 'Assigned archive' });
  await authed(app, admin).patch(`/api/issues/${assigned.body.data._id}/assign`, { assignee: bob.user.id });
  assert.equal((await authed(app, alice).patch(`/api/issues/${assigned.body.data._id}/archive`)).status, 403);

  const viaDelete = await authed(app, admin).del(`/api/issues/${assigned.body.data._id}`);
  assert.equal(viaDelete.status, 200);
  assert.ok((await Issue.findById(assigned.body.data._id)).archivedAt);
});

test('restore: admin-only, exact pre-archive status, activity; USER restore -> 403', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const created = await authed(app, alice).post('/api/issues', { title: 'Restore me', priority: 'HIGH' });
  const id = created.body.data._id;

  // Admin moves to IN_PROGRESS then archives: restore must return IN_PROGRESS.
  await authed(app, admin).patch(`/api/issues/${id}/status`, { status: 'IN_PROGRESS' });
  await authed(app, admin).patch(`/api/issues/${id}/archive`);

  assert.equal((await authed(app, alice).patch(`/api/issues/${id}/restore`)).status, 403);
  const restored = await authed(app, admin).patch(`/api/issues/${id}/restore`);
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  assert.equal(restored.body.data.status, 'IN_PROGRESS');
  assert.equal(restored.body.data.archivedAt, null);
  assert.equal(restored.body.data.priority, 'HIGH');

  const restoreActivity = await Activity.findOne({ issue: id, action: 'RESTORED' });
  assert.ok(restoreActivity);
});

test('restore: blocked with 409 when category inactive', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const admin = await makeAdminSession(app, User);
  const cat = await makeCategory(app, admin, 'Backend');
  const created = await authed(app, alice).post('/api/issues', { title: 'Cat issue', category: cat._id });
  const id = created.body.data._id;
  await authed(app, admin).patch(`/api/issues/${id}/archive`);
  await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: false });

  const blocked = await authed(app, admin).patch(`/api/issues/${id}/restore`);
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body));

  await authed(app, admin).patch(`/api/categories/${cat._id}/status`, { isActive: true });
  assert.equal((await authed(app, admin).patch(`/api/issues/${id}/restore`)).status, 200);
});

test('invalid ObjectId params -> 400; unknown id -> 404', async () => {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  assert.equal((await authed(app, alice).get('/api/issues/not-an-id')).status, 400);
  assert.equal((await authed(app, alice).get('/api/issues/507f1f77bcf86cd799439011')).status, 404);
});
