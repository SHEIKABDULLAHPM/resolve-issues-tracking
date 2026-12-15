const Activity = require('../models/activity.model');
const AuditLog = require('../models/auditLog.model');

/**
 * Append-only recording services. These are the ONLY write paths for
 * Activity/AuditLog documents — intentionally no update/delete functions.
 * Every issue mutation in issue.service.js funnels through `record` inside
 * the same transaction (or sequential fallback) as the issue write.
 */

function snapshotValue(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  // ObjectIds and refs serialize to their string id.
  if (typeof value === 'object' && typeof value.toString === 'function' && value.constructor?.name === 'ObjectId') {
    return String(value);
  }
  return value;
}

/**
 * Diff two plain snapshots over `fields`, returning [{field, from, to}]
 * for fields whose values actually changed. Values are normalized through
 * snapshotValue so ObjectIds compare as strings.
 */
function diffChanges(before, after, fields) {
  const changes = [];
  for (const field of fields) {
    const from = snapshotValue(before?.[field]);
    const to = snapshotValue(after?.[field]);
    if (String(from) !== String(to)) changes.push({ field, from, to });
  }
  return changes;
}

/**
 * Record one issue activity entry.
 * @param {object} args
 * @param {import('mongoose').ClientSession|null} args.session
 * @param {string} args.issue  issue id
 * @param {string} args.actor  acting user id
 * @param {string} args.action one of Activity.ACTIONS
 * @param {Array}  [args.changes]
 * @param {string} [args.details]
 * `args._failForTest` throws before writing (rollback proof in tests).
 */
async function record({ session = null, issue, actor, action, changes = [], details = '', _failForTest = false }) {
  if (_failForTest) throw new Error('activity record forced to fail (test injection)');
  return Activity.create([{ issue, actor, action, changes, details }], session ? { session } : undefined)
    .then((docs) => docs[0]);
}

/** Record a non-issue audit entry (user activation, category changes). */
async function recordAudit({ session = null, actor, action, targetType, targetId, changes = [], details = '' }) {
  return AuditLog.create(
    [{ actor, action, targetType, targetId, changes, details }],
    session ? { session } : undefined
  ).then((docs) => docs[0]);
}

const TRACKED_FIELDS = ['title', 'description', 'status', 'priority', 'category', 'assignee', 'archivedAt'];

/** Plain snapshot of the tracked issue fields for diffing. */
function snapshotIssue(issue) {
  const obj = typeof issue?.toObject === 'function' ? issue.toObject() : (issue || {});
  return {
    title: obj.title ?? null,
    description: obj.description ?? null,
    status: obj.status ? String(obj.status) : null,
    priority: obj.priority ? String(obj.priority) : null,
    category: obj.category ? String(obj.category) : null,
    assignee: obj.assignee ? String(obj.assignee) : null,
    archivedAt: obj.archivedAt ? new Date(obj.archivedAt).toISOString() : null,
    reporter: obj.reporter ? String(obj.reporter) : null,
  };
}

module.exports = { record, recordAudit, diffChanges, snapshotIssue, snapshotValue, TRACKED_FIELDS };
