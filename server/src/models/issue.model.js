const mongoose = require('mongoose');

const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

// Legacy -> canonical value maps. Legacy status used 'in-progress' (hyphen);
// Phase 4 canonical form is 'IN_PROGRESS'. Setters normalize on every write
// so lowercase client input can never enter the DB in a non-canonical form.
const STATUS_MAP = {
  open: 'OPEN',
  'in-progress': 'IN_PROGRESS',
  in_progress: 'IN_PROGRESS',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
};
const PRIORITY_MAP = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' };

function normalizeStatus(value) {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return STATUS_MAP[key] || value.trim().toUpperCase();
}
function normalizePriority(value) {
  if (typeof value !== 'string') return value;
  const key = value.trim().toLowerCase();
  return PRIORITY_MAP[key] || value.trim().toUpperCase();
}

const issueSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [3, 'Title must be at least 3 characters'],
      maxlength: [200, 'Title must be at most 200 characters'],
    },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    status: {
      type: String,
      enum: { values: STATUSES, message: 'Status must be OPEN, IN_PROGRESS, RESOLVED or CLOSED' },
      default: 'OPEN',
      set: normalizeStatus,
      index: true,
    },
    priority: {
      type: String,
      enum: { values: PRIORITIES, message: 'Priority must be LOW, MEDIUM, HIGH or CRITICAL' },
      default: 'MEDIUM',
      set: normalizePriority,
      index: true,
    },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    // Creator — always set by the service from req.user.id, never from client input.
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Reporter is required'],
      index: true,
    },
    // Soft-delete archival. archivedAt != null means archived; the pre-archive
    // status is preserved in `statusBeforeArchive` so restore is exact.
    archivedAt: { type: Date, default: null },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    statusBeforeArchive: { type: String, enum: [...STATUSES, null], default: null },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

issueSchema.index({ status: 1, archivedAt: 1 });
issueSchema.index({ assignee: 1, status: 1 });
issueSchema.index({ reporter: 1, createdAt: -1 });
issueSchema.index({ title: 'text', description: 'text' });

// Serialize with canonical uppercase enums even for pre-migration legacy
// documents read straight from Mongo (setters only run on writes).
const originalToJSON = issueSchema.methods.toJSON;
issueSchema.methods.toJSON = function toIssueJSON() {
  const obj = originalToJSON ? originalToJSON.call(this) : this.toObject();
  if (obj.status) obj.status = normalizeStatus(obj.status);
  if (obj.priority) obj.priority = normalizePriority(obj.priority);
  return obj;
};

const Issue = mongoose.models.Issue || mongoose.model('Issue', issueSchema);

module.exports = Issue;
module.exports.STATUSES = STATUSES;
module.exports.PRIORITIES = PRIORITIES;
module.exports.STATUS_MAP = STATUS_MAP;
module.exports.PRIORITY_MAP = PRIORITY_MAP;
module.exports.normalizeStatus = normalizeStatus;
module.exports.normalizePriority = normalizePriority;
