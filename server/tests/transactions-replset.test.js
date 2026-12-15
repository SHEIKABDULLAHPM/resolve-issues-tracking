const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { startTestDbReplSet, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession } = require('./helpers/session');

let app;
let Issue;
let Activity;

before(async () => {
  await startTestDbReplSet();
  app = getApp();
  Issue = require('../src/models/issue.model');
  Activity = require('../src/models/activity.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

test('replica set detected: transactions supported and commit issue+activity together', async () => {
  const { detectSupportsTransactions, resetTransactionCache } = require('../src/utils/transactions');
  resetTransactionCache();
  assert.equal(await detectSupportsTransactions(mongoose.connection), true);

  const issueService = require('../src/services/issue.service');
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const created = await issueService.createIssue(
    { id: alice.user.id, role: 'USER' },
    { title: 'Transactional create', priority: 'HIGH' }
  );
  assert.ok(await Issue.findById(created._id));
  assert.equal(await Activity.countDocuments({ issue: created._id }), 1);
});

test('rollback: forced activity failure aborts the issue write too (no orphan)', async () => {
  const issueService = require('../src/services/issue.service');
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });

  await assert.rejects(
    () => issueService.createIssue(
      { id: alice.user.id, role: 'USER' },
      { title: 'Must roll back', priority: 'LOW' },
      { _failActivityForTest: true }
    ),
    /forced to fail/
  );

  assert.equal(await Issue.countDocuments({ title: 'Must roll back' }), 0,
    'issue write must be rolled back when activity creation fails');
  assert.equal(await Activity.countDocuments(), 0);
});

test('rollback on update: failed activity write leaves issue unchanged', async () => {
  const activityService = require('../src/services/activity.service');
  const { withTransaction } = require('../src/utils/transactions');
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const issueService = require('../src/services/issue.service');
  const created = await issueService.createIssue(
    { id: alice.user.id, role: 'USER' },
    { title: 'Stable title', priority: 'LOW' }
  );

  // Simulate the exact pattern updateIssue uses: mutate + save inside the
  // transaction with a good activity write first, then verify a failing
  // activity write aborts the whole unit by exercising withTransaction
  // directly against the same models.
  const doc = await Issue.findById(created._id);
  await assert.rejects(
    () => withTransaction(async (session) => {
      doc.title = 'Changed in aborted txn';
      await doc.save({ session });
      await activityService.record({
        session, issue: doc._id, actor: alice.user.id, action: 'UPDATED',
        changes: [{ field: 'title', from: 'Stable title', to: 'Changed in aborted txn' }],
        _failForTest: true,
      });
    }),
    /forced to fail/
  );

  const after = await Issue.findById(created._id);
  assert.equal(after.title, 'Stable title', 'aborted transaction left issue untouched');
});
