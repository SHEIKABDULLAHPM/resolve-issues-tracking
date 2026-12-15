const mongoose = require('mongoose');

const ACTIONS = [
  'CREATED',
  'UPDATED',
  'STATUS_CHANGED',
  'PRIORITY_CHANGED',
  'CATEGORY_CHANGED',
  'ASSIGNED',
  'REASSIGNED',
  'ARCHIVED',
  'RESTORED',
  'COMMENTED',
];

/**
 * Append-only issue activity history. Created exclusively by the activity
 * service; there are intentionally NO update/delete endpoints or helpers.
 * Each record carries the actor, the issue, the action, and field-level
 * diffs ({ field, from, to }) plus an optional human-readable detail.
 */
const activitySchema = new mongoose.Schema(
  {
    issue: { type: mongoose.Schema.Types.ObjectId, ref: 'Issue', required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: {
      type: String,
      enum: { values: ACTIONS, message: 'Invalid activity action' },
      required: true,
    },
    changes: {
      type: [
        {
          _id: false,
          field: { type: String, required: true },
          // `from`/`to` hold string/number/boolean/null snapshots (ids as
          // strings) so history survives user/category deletion semantics.
          from: { type: mongoose.Schema.Types.Mixed, default: null },
          to: { type: mongoose.Schema.Types.Mixed, default: null },
        },
      ],
      default: [],
    },
    details: { type: String, maxlength: 1000, default: '' },
  },
  { timestamps: true }
);

activitySchema.index({ issue: 1, createdAt: -1 });
activitySchema.index({ actor: 1, createdAt: -1 });

const Activity = mongoose.models.Activity || mongoose.model('Activity', activitySchema);

module.exports = Activity;
module.exports.ACTIONS = ACTIONS;
