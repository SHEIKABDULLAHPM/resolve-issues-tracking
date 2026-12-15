const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { startTestDb, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, makeAdminSession, makeCategory, authed } = require('./helpers/session');

let app;
let User;

before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

async function seedDataset() {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const bob = await registerSession(app, { username: 'bob', email: 'bob@example.com' });
  const admin = await makeAdminSession(app, User);
  const catBackend = await makeCategory(app, admin, 'Backend');
  const catFrontend = await makeCategory(app, admin, 'Frontend');

  const mk = (s, body) => authed(app, s).post('/api/issues', body);
  await mk(alice, { title: 'Login page crashes', description: 'SSO redirect loop on login', priority: 'HIGH', category: catFrontend._id });
  const assigned = await mk(alice, { title: 'Database connection pool', description: 'pool exhausted under load', priority: 'CRITICAL', category: catBackend._id });
  await authed(app, admin).patch(`/api/issues/${assigned.body.data._id}/assign`, { assignee: bob.user.id });
  await mk(bob, { title: 'Fix login typo', description: 'button label wrong', priority: 'LOW', category: catFrontend._id });
  await mk(alice, { title: 'Upgrade dependencies', description: 'security audit findings', priority: 'MEDIUM' });
  return { alice, bob, admin, catBackend, catFrontend };
}

test('pagination: page/limit/total/totalPages; limit >50 clamped to 50', async () => {
  const { admin } = await seedDataset();
  const p1 = await authed(app, admin).get('/api/issues?page=1&limit=2');
  assert.equal(p1.status, 200);
  assert.equal(p1.body.data.length, 2);
  assert.deepEqual(
    { page: p1.body.pagination.page, limit: p1.body.pagination.limit, total: p1.body.pagination.total, totalPages: p1.body.pagination.totalPages },
    { page: 1, limit: 2, total: 4, totalPages: 2 }
  );
  const p2 = await authed(app, admin).get('/api/issues?page=2&limit=2');
  assert.equal(p2.body.data.length, 2);
  assert.notEqual(p1.body.data[0]._id, p2.body.data[0]._id);

  const clamped = await authed(app, admin).get('/api/issues?limit=500');
  assert.equal(clamped.body.pagination.limit, 50);

  const defaultPage = await authed(app, admin).get('/api/issues');
  assert.equal(defaultPage.body.pagination.limit, 10);
});

test('text search matches title and description (case-insensitive)', async () => {
  const { alice } = await seedDataset();
  const byTitle = await authed(app, alice).get('/api/issues?search=LOGIN');
  const titles = byTitle.body.data.map((d) => d.title);
  assert.ok(titles.includes('Login page crashes'));
  assert.ok(!titles.includes('Database connection pool'));

  const byDesc = await authed(app, alice).get('/api/issues?search=pool');
  assert.equal(byDesc.body.data.length, 1);
  assert.equal(byDesc.body.data[0].title, 'Database connection pool');
});

test('filters: status, priority, category, assignee — and combined', async () => {
  const { admin, bob, catFrontend, alice } = await seedDataset();
  // Move one issue to IN_PROGRESS as its assignee.
  const assigned = await authed(app, admin).get('/api/issues?assignee=' + bob.user.id);
  const target = assigned.body.data[0];
  await authed(app, bob).patch(`/api/issues/${target._id}/status`, { status: 'IN_PROGRESS' });

  const inProgress = await authed(app, admin).get('/api/issues?status=IN_PROGRESS');
  assert.equal(inProgress.body.data.length, 1);

  const high = await authed(app, admin).get('/api/issues?priority=CRITICAL');
  assert.equal(high.body.data.length, 1);
  assert.equal(high.body.data[0].title, 'Database connection pool');

  const frontend = await authed(app, admin).get(`/api/issues?category=${catFrontend._id}`);
  assert.equal(frontend.body.data.length, 2);

  const bobs = await authed(app, admin).get(`/api/issues?assignee=${bob.user.id}`);
  assert.equal(bobs.body.data.length, 1);
  const assignedTo = await authed(app, admin).get(`/api/issues?assignedTo=${bob.user.id}`);
  assert.equal(assignedTo.body.data.length, 1);
  const unassigned = await authed(app, admin).get('/api/issues?assignedTo=unassigned');
  assert.equal(unassigned.status, 200);
  assert.equal(unassigned.body.pagination.total, 3);
  assert.ok(unassigned.body.data.every((issue) => issue.assignee === null));
  assert.equal((await authed(app, admin).get('/api/issues?assignedTo=not-a-user')).status, 400);

  // Combined: alice-visible + priority HIGH + search login -> exactly the crash issue.
  const combined = await authed(app, alice).get('/api/issues?search=login&priority=HIGH');
  assert.equal(combined.body.data.length, 1);
  assert.equal(combined.body.data[0].title, 'Login page crashes');

  // Lowercase filter input normalized.
  const lower = await authed(app, admin).get('/api/issues?status=in-progress');
  assert.equal(lower.body.data.length, 1);
});

test('creator filter: ADMIN allowed; USER -> 403', async () => {
  const { alice, admin } = await seedDataset();
  const asAdmin = await authed(app, admin).get(`/api/issues?creator=${alice.user.id}`);
  assert.equal(asAdmin.status, 200);
  assert.equal(asAdmin.body.data.length, 3); // alice created 3 of 4
  const byCreatedBy = await authed(app, admin).get(`/api/issues?createdBy=${alice.user.id}`);
  assert.equal(byCreatedBy.status, 200);
  assert.equal(byCreatedBy.body.data.length, 3);

  const asUser = await authed(app, alice).get(`/api/issues?creator=${alice.user.id}`);
  assert.equal(asUser.status, 403);
});

test('sorting: allow-listed fields asc/desc; invalid sort -> 400', async () => {
  const { admin } = await seedDataset();
  const asc = await authed(app, admin).get('/api/issues?sort=title&limit=50');
  assert.equal(asc.status, 200);
  const titles = asc.body.data.map((d) => d.title);
  assert.deepEqual(titles, [...titles].sort());

  const desc = await authed(app, admin).get('/api/issues?sort=-title&limit=50');
  assert.equal(desc.body.data[0].title, titles[titles.length - 1]);
  const sortBy = await authed(app, admin).get('/api/issues?sortBy=title&sortOrder=desc&limit=50');
  assert.equal(sortBy.body.data[0].title, titles[titles.length - 1]);

  assert.equal((await authed(app, admin).get('/api/issues?sort=password')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?sort=createdAt;drop')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?sortBy=password&sortOrder=desc')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?sortOrder=desc')).status, 400);
});

test('archived visibility: excluded by default; ADMIN archived=true lists archived only; USER archived=true ignored (non-archived scoped list)', async () => {
  const { alice, admin } = await seedDataset();
  const list = await authed(app, admin).get('/api/issues?limit=50');
  const victim = list.body.data[0];
  await authed(app, admin).patch(`/api/issues/${victim._id}/archive`);

  const defaultList = await authed(app, admin).get('/api/issues?limit=50');
  assert.equal(defaultList.body.pagination.total, 3);

  const archivedList = await authed(app, admin).get('/api/issues?archived=true&limit=50');
  assert.equal(archivedList.body.data.length, 1);
  assert.equal(archivedList.body.data[0]._id, victim._id);
  assert.ok(archivedList.body.data[0].archivedAt);

  // USER passing archived=true: flag is ADMIN-only, so it is ignored and the
  // normal visibility-scoped NON-archived list is returned (alice created 3,
  // minus the archived victim if it was hers — dataset victim is the newest
  // alice issue, so she sees 2). Crucially: NONE of them is archived.
  const userArchived = await authed(app, alice).get('/api/issues?archived=true&limit=50');
  assert.equal(userArchived.status, 200);
  for (const d of userArchived.body.data) assert.equal(d.archivedAt, null, 'USERs never receive archived issues');
});

test('invalid query values -> 400 (bad status/priority/limit)', async () => {
  const { admin } = await seedDataset();
  assert.equal((await authed(app, admin).get('/api/issues?status=BOGUS')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?priority=urgent')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?limit=0')).status, 400);
  assert.equal((await authed(app, admin).get('/api/issues?page=-1')).status, 400);
});
