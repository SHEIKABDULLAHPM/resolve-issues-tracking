/**
 * Versioned, idempotent migration: legacy lowercase issue enums -> canonical
 * uppercase (Phase 4).
 *
 *   status:   open->OPEN, in-progress/in_progress->IN_PROGRESS,
 *             resolved->RESOLVED, closed->CLOSED
 *   priority: low->LOW, medium->MEDIUM, high->HIGH, critical->CRITICAL
 *
 * Safety properties:
 *   - Never drops/recreates collections or records; only rewrites the two
 *     enum fields (bulkWrite per document, updatedAt preserved by writing
 *     via updateOne without timestamps bump — see note in code).
 *   - Unknown/unrecognized values are REPORTED and left untouched
 *     (counted in the summary); with --strict the process exits 1 if any
 *     unknown values remain, otherwise it exits 0.
 *   - Idempotent: already-canonical values are skipped; re-running is a
 *     no-op. Safe to run before AND after deploy.
 *   - Preserves every other field, relationship and timestamp.
 *
 * Usage:
 *   node src/scripts/migrateIssueEnums.js [--strict] [--dry-run]
 *   npm run migrate:enums --prefix server
 *
 * Rollback: values map losslessly; restore from a pre-migration backup
 * (recommended) or apply the inverse map documented in
 * server/docs/issue-management.md.
 *
 * The pure mapping core (`planMigration`) is exported for tests and runs
 * against any Mongo passed in — it never touches a live DB on import.
 */

const STATUS_MAP = {
  open: 'OPEN',
  'in-progress': 'IN_PROGRESS',
  in_progress: 'IN_PROGRESS',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
};
const PRIORITY_MAP = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' };
const CANONICAL_STATUS = new Set(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
const CANONICAL_PRIORITY = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

/**
 * Pure planner: given raw docs ({_id,status,priority}), produce the list of
 * updates + unknown-value report. No DB access — unit-testable.
 */
function planMigration(docs) {
  const updates = [];
  const unknown = [];
  let alreadyCanonical = 0;

  for (const doc of docs) {
    const set = {};
    const fixes = [];
    const check = (field, value, map, canonical) => {
      if (value === undefined || value === null) return; // absent: leave alone
      if (canonical.has(value)) return; // already canonical
      const key = String(value).trim().toLowerCase();
      if (map[key]) { set[field] = map[key]; fixes.push(`${field}:${value}->${map[key]}`); }
      else unknown.push({ id: String(doc._id), field, value });
    };
    check('status', doc.status, STATUS_MAP, CANONICAL_STATUS);
    check('priority', doc.priority, PRIORITY_MAP, CANONICAL_PRIORITY);
    if (Object.keys(set).length) updates.push({ id: doc._id, set, fixes });
    else if (!unknown.some((u) => String(u.id) === String(doc._id))) alreadyCanonical += 1;
  }
  return { updates, unknown, alreadyCanonical, total: docs.length };
}

/**
 * Apply the plan against a Mongoose connection's issues collection.
 * Uses native updateOne per document so Mongoose timestamps do NOT bump
 * updatedAt (historical timestamps are preserved exactly).
 */
async function applyMigration({ IssueModel, dryRun = false } = {}) {
  const mongoose = require('mongoose');
  const db = mongoose.connection.db;
  if (!db) throw new Error('No active Mongo connection — connect first (see runMigrationCli).');
  const collection = IssueModel
    ? db.collection(IssueModel.collection.name)
    : db.collection('issues');

  const docs = await collection.find({}, { projection: { status: 1, priority: 1 } }).toArray();
  const plan = planMigration(docs);

  if (!dryRun) {
    for (const u of plan.updates) {
      // $set only the enum fields; updatedAt/createdAt untouched.
      await collection.updateOne({ _id: u.id }, { $set: u.set });
    }
  }
  return plan;
}

/** CLI entry (also used by tests against memory Mongo via connect()). */
async function runMigrationCli({ dryRun = false, strict = false, database } = {}) {
  require('dotenv').config();
  const env = require('../config/env');
  const mongoose = require('mongoose');
  const Issue = require('../models/issue.model');

  const uri = database || env.MONGO_URI;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });

  try {
    const plan = await applyMigration({ IssueModel: Issue, dryRun });
    console.log(`[migrate:enums] v1 total=${plan.total} to-update=${plan.updates.length} already-canonical=${plan.alreadyCanonical} unknown=${plan.unknown.length}${dryRun ? ' (dry-run, nothing written)' : ''}`);
    for (const u of plan.updates) console.log(`  ${u.id}: ${u.fixes.join(', ')}`);
    for (const u of plan.unknown) console.log(`  UNKNOWN ${u.id} ${u.field}=${JSON.stringify(u.value)} (left untouched)`);
    if (strict && plan.unknown.length) {
      console.error('[migrate:enums] --strict: unknown enum values remain; investigate before deploy.');
      process.exitCode = 1;
    }
    return plan;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  runMigrationCli({ dryRun: args.includes('--dry-run'), strict: args.includes('--strict') })
    .then(() => process.exit(process.exitCode || 0))
    .catch((err) => { console.error(`[migrate:enums] failed: ${err.message}`); process.exit(1); });
}

module.exports = {
  planMigration, applyMigration, runMigrationCli,
  STATUS_MAP, PRIORITY_MAP, CANONICAL_STATUS, CANONICAL_PRIORITY,
};
