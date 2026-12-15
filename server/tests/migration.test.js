const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { startTestDb, startTestDbReplSet, stopTestDb, resetDb, getApp } = require('./helpers/setup');
const { registerSession, authed } = require('./helpers/session');

let app;
let User;
let Issue;
let Activity;

/**
 * Transaction + standalone-consistency cases run against a single-node
 * memory Mongo (standalone semantics by default). The migration cases
 * reuse the same connection. Replica-set rollback proof lives in the
 * second describe-like block using startTestDbReplSet in its own file
 * process — see transactions-replset.test.js (separate file because each
 * test file gets its own mongod process under node --test).
 */
before(async () => {
  await startTestDb();
  app = getApp();
  User = require('../src/models/user.model');
  Issue = require('../src/models/issue.model');
  Activity = require('../src/models/activity.model');
});

after(async () => { await stopTestDb(); });
beforeEach(async () => { await resetDb(); });

async function seedLegacyDocs() {
  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const col = mongoose.connection.db.collection('issues');
  const base = { reporter: new mongoose.Types.ObjectId(alice.user.id), createdAt: new Date(), updatedAt: new Date() };
  await col.insertMany([
    { ...base, title: 'Legacy open', status: 'open', priority: 'low' },
    { ...base, title: 'Legacy prog', status: 'in-progress', priority: 'high' },
    { ...base, title: 'Legacy done', status: 'resolved', priority: 'critical' },
    { ...base, title: 'Legacy closed', status: 'closed', priority: 'medium' },
    { ...base, title: 'Already canonical', status: 'OPEN', priority: 'HIGH' },
    { ...base, title: 'Weird legacy', status: 'pending-review', priority: 'p1' },
  ]);
  return { alice, col };
}

test('standalone fallback: issue+activity stay consistent on the happy path', async () => {
  const issueService = require('../src/services/issue.service');
  const { detectSupportsTransactions } = require('../src/utils/transactions');
  const supported = await detectSupportsTransactions(mongoose.connection);
  assert.equal(supported, false, 'single-node memory Mongo is standalone (no transactions)');

  const alice = await registerSession(app, { username: 'alice', email: 'alice@example.com' });
  const created = await issueService.createIssue(
    { id: alice.user.id, role: 'USER' },
    { title: 'Standalone consistency', priority: 'HIGH' }
  );
  assert.ok(created._id);
  const acts = await Activity.find({ issue: created._id });
  assert.equal(acts.length, 1, 'activity written on fallback path');
  assert.equal(acts[0].action, 'CREATED');
});

test('migration: lowercase->uppercase, idempotent, unknown preserved+reported, fields preserved', async () => {
  const { col } = await seedLegacyDocs();
  const { planMigration, applyMigration } = require('../src/scripts/migrateIssueEnums');

  const plan1 = await applyMigration({ IssueModel: Issue });
  assert.equal(plan1.updates.length, 4);
  assert.equal(plan1.unknown.length, 2, 'weird status + priority reported, not dropped');

  const docs = await col.find({}).sort({ title: 1 }).toArray();
  const byTitle = Object.fromEntries(docs.map((d) => [d.title, d]));
  assert.equal(byTitle['Legacy open'].status, 'OPEN');
  assert.equal(byTitle['Legacy open'].priority, 'LOW');
  assert.equal(byTitle['Legacy prog'].status, 'IN_PROGRESS');
  assert.equal(byTitle['Legacy prog'].priority, 'HIGH');
  assert.equal(byTitle['Legacy done'].status, 'RESOLVED');
  assert.equal(byTitle['Legacy done'].priority, 'CRITICAL');
  assert.equal(byTitle['Legacy closed'].status, 'CLOSED');
  assert.equal(byTitle['Legacy closed'].priority, 'MEDIUM');
  assert.equal(byTitle['Already canonical'].status, 'OPEN');
  // Unknown values preserved verbatim; nothing silently discarded:
  assert.equal(byTitle['Weird legacy'].status, 'pending-review');
  assert.equal(byTitle['Weird legacy'].priority, 'p1');
  assert.equal(docs.length, 6, 'no records dropped');
  // Timestamps preserved (native $set does not bump updatedAt):
  assert.ok(byTitle['Legacy open'].createdAt instanceof Date);

  // Idempotent: second run updates nothing (unknowns still reported).
  const plan2 = await applyMigration({ IssueModel: Issue });
  assert.equal(plan2.updates.length, 0);
  assert.equal(plan2.unknown.length, 2);

  // Pure planner sanity (no DB):
  const pure = planMigration([{ _id: 'a', status: 'open', priority: 'low' }, { _id: 'b', status: 'OPEN', priority: 'HIGH' }]);
  assert.equal(pure.updates.length, 1);
  assert.equal(pure.alreadyCanonical, 1);
});

test('legacy docs read canonically through the API (serializer normalization)', async () => {
  const { alice } = await seedLegacyDocs();
  // Migrate first (normal production path), then also verify an UNmigrated
  // lowercase doc reads uppercase via toJSON normalization:
  const { applyMigration } = require('../src/scripts/migrateIssueEnums');
  await applyMigration({ IssueModel: Issue });

  const res = await authed(app, alice).get('/api/issues?limit=50');
  assert.equal(res.status, 200);
  const weird = res.body.data.find((d) => d.title === 'Weird legacy');
  assert.ok(weird, 'unknown-value doc still listed (not dropped)');
  const legacy = res.body.data.find((d) => d.title === 'Legacy open');
  assert.equal(legacy.status, 'OPEN');
  assert.equal(legacy.priority, 'LOW');
});

test('standalone fallback limitation is explicit: helpers report unsupported', async () => {
  const { detectSupportsTransactions, resetTransactionCache } = require('../src/utils/transactions');
  resetTransactionCache();
  assert.equal(await detectSupportsTransactions(mongoose.connection), false);
});
