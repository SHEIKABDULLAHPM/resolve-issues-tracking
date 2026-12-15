const mongoose = require('mongoose');

const ACTIONS = [
  'USER_ACTIVATION_CHANGED',
  'CATEGORY_CREATED',
  'CATEGORY_UPDATED',
  'CATEGORY_STATUS_CHANGED',
];

/**
 * Audit log for non-issue mutations (user activation, category management).
 * Issue mutations live in Activity; this collection keeps those semantics
 * separate while satisfying "record in activity history or appropriate
 * audit log". Append-only by convention (no update/delete API).
 */
const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: {
      type: String,
      enum: { values: ACTIONS, message: 'Invalid audit action' },
      required: true,
    },
    targetType: { type: String, enum: ['User', 'Category', 'Issue'], required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    changes: {
      type: [
        {
          _id: false,
          field: { type: String, required: true },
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

auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });

const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);

module.exports = AuditLog;
module.exports.ACTIONS = ACTIONS;
