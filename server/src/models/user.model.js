const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// bcryptjs cost factor. 12 is the current production baseline for
// interactive login (~250ms/hash on typical hardware); registration/login
// rates are additionally throttled by the rate limiters.
const BCRYPT_ROUNDS = 12;

const ROLES = ['USER', 'ADMIN'];

// Pre-hash guard for legacy documents stored with lowercase roles ('user' /
// 'admin'): any value is normalized to uppercase before enum validation, so
// both old and new documents read as USER/ADMIN consistently.
const normalizeRole = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [3, 'Username must be at least 3 characters'],
      maxlength: [30, 'Username must be at most 30 characters'],
      match: [/^[a-z0-9_.-]+$/, 'Username may only contain letters, numbers, underscores, dots and hyphens'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: [254, 'Email must be at most 254 characters'],
      // Deliberately simple RFC-5322-ish check; the express-validator layer
      // performs the primary format validation at the API boundary.
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      // Never returned by queries unless explicitly requested with
      // .select('+password') (login). Hashing happens in the pre-save hook.
      select: false,
      maxlength: [200, 'Password is too long'],
    },
    role: {
      type: String,
      enum: { values: ROLES, message: 'Role must be USER or ADMIN' },
      default: 'USER',
      set: normalizeRole,
    },
    // Phase 4 activation management. Default true keeps every existing
    // (pre-field) user active; only ADMIN may toggle via
    // PATCH /api/admin/users/:id/status. Inactive users cannot log in,
    // live sessions are rejected by auth middleware, and they cannot be
    // assigned issues. Deactivation never deletes user/issues/activity.
    isActive: { type: Boolean, default: true, index: true },
  },
  // Keep the collection shape stable but manage createdAt/updatedAt
  // canonically (previous schema only had createdAt, updated by hand in
  // other models; users get both via timestamps).
  { timestamps: true }
);

// Unique indexes come from `unique: true` on username/email above — do not
// redeclare them with schema.index() (Mongoose warns and ignores duplicates).

// Hash the password before save — and only when it changed — so registration,
// the admin seed script, and any future password change all share one path.
// Plaintext passwords never reach MongoDB through save()/create().
// NOTE (Mongoose 9): async pre-save hooks take NO `next` callback — an async
// hook's rejection/resolution drives completion. Declaring `next` makes
// Mongoose call it with no callback argument, hence `next is not a function`.
userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
  this.password = await bcrypt.hash(this.password, salt);
});

/** Verify a plaintext candidate against the stored hash. Requires the doc to
 *  have been loaded with .select('+password'). Returns false (never throws)
 *  for a missing/empty hash so callers can use one generic 401 path. */
userSchema.methods.comparePassword = async function comparePassword(candidate) {
  if (!candidate || !this.password) return false;
  try {
    return await bcrypt.compare(candidate, this.password);
  } catch {
    return false;
  }
};

/** Public profile shape for API responses — never includes the password. */
userSchema.methods.toPublicProfile = function toPublicProfile() {
  return {
    id: String(this._id),
    username: this.username,
    email: this.email,
    role: normalizeRole(this.role) || 'USER',
    isActive: this.isActive !== false,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const User =
  mongoose.models.User || mongoose.model('User', userSchema);

module.exports = User;
module.exports.ROLES = ROLES;
module.exports.normalizeRole = normalizeRole;
module.exports.BCRYPT_ROUNDS = BCRYPT_ROUNDS;
