/**
 * Secure admin seed script.
 *
 * Usage:
 *   ADMIN_USERNAME=... ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed:admin --prefix server
 * (or set those vars in server/.env — see .env.example)
 *
 * Security properties:
 * - Credentials come from ENVIRONMENT ONLY. Never from argv (visible in
 *   process lists / shell history) and never hardcoded.
 * - Password goes through the User model's pre-save bcryptjs hook, exactly
 *   like a registration — plaintext never reaches MongoDB via save().
 * - Idempotent and non-destructive: if the email already exists, the user is
 *   promoted to ADMIN and their existing password is LEFT UNTOUCHED. It only
 *   creates a new account when none exists for that email.
 * - Exits non-zero with an actionable message on any misconfiguration.
 *
 * The seedAdmin() function is exported for the integration tests; running
 * this file directly executes the CLI.
 *
 * Requires: MONGO_URI, JWT_SECRET (>=32 chars, via validated env), plus
 * ADMIN_USERNAME / ADMIN_EMAIL / ADMIN_PASSWORD.
 */

async function seedAdmin({ username, email, password } = {}) {
  const User = require('../models/user.model');
  const { mongoose } = require('../config/database');

  const u = (username || process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const e = (email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const p = password || process.env.ADMIN_PASSWORD || '';

  const missing = [];
  if (!u) missing.push('ADMIN_USERNAME');
  if (!e) missing.push('ADMIN_EMAIL');
  if (!p) missing.push('ADMIN_PASSWORD');
  if (missing.length) {
    throw new Error(`seed:admin: missing required environment variable(s): ${missing.join(', ')}. Set them in server/.env (see .env.example) — never pass credentials as CLI arguments.`);
  }
  if (p.length < 8) {
    throw new Error('seed:admin: ADMIN_PASSWORD must be at least 8 characters (matches registration validation).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
    throw new Error('seed:admin: ADMIN_EMAIL is not a valid email address.');
  }
  if (!/^[a-z0-9_.-]+$/.test(u) || u.length < 3 || u.length > 30) {
    throw new Error('seed:admin: ADMIN_USERNAME must be 3-30 chars: letters, numbers, underscores, dots, hyphens.');
  }

  if (mongoose.connection.readyState !== 1) {
    const env = require('../config/env');
    await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
  }

  const existing = await User.findOne({ email: e });
  if (existing) {
    if ((existing.role || '').toUpperCase() !== 'ADMIN') {
      existing.role = 'ADMIN';
      await existing.save(); // password unchanged => hook does not re-hash
      return { created: false, promoted: true, user: existing.toPublicProfile() };
    }
    return { created: false, promoted: false, user: existing.toPublicProfile() };
  }

  const user = await User.create({ username: u, email: e, password: p, role: 'ADMIN' });
  return { created: true, promoted: false, user: user.toPublicProfile() };
}

if (require.main === module) {
  (async () => {
    const { closeDB } = require('../config/database');
    try {
      const result = await seedAdmin();
      console.log(result.created
        ? `Admin created: ${result.user.email} (${result.user.username})`
        : result.promoted
          ? `Existing user promoted to ADMIN: ${result.user.email} (password unchanged)`
          : `Admin already exists: ${result.user.email} (unchanged)`);
      await closeDB();
      process.exit(0);
    } catch (err) {
      console.error(`seed:admin failed: ${err.message}`);
      try { await closeDB(); } catch { /* already closed */ }
      process.exit(1);
    }
  })();
}

module.exports = { seedAdmin };
