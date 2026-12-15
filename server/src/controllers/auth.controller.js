const bcrypt = require('bcryptjs');
const User = require('../models/user.model');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { setAuthCookie, clearAuthCookie } = require('../utils/authCookie');
const { setCsrfCookie, clearCsrfCookie, issueCsrfToken } = require('../utils/csrf');

// A real bcrypt hash of a random string, used to spend ~the same time on the
// "user does not exist" login path as on "wrong password", so response timing
// does not reveal whether an email is registered. Generated once at boot
// (cost matches the model's BCRYPT_ROUNDS) rather than logged or stored.
const DUMMY_HASHPromise = bcrypt.hash('resolveiq-dummy-login-padding', 12);
let DUMMY_HASH = null;
DUMMY_HASHPromise.then((h) => { DUMMY_HASH = h; }).catch(() => {});

async function dummyCompare(password) {
  const hash = DUMMY_HASH || (await DUMMY_HASHPromise.catch(() => null));
  if (hash) {
    try { await bcrypt.compare(password || '', hash); } catch { /* timing only */ }
  }
}

const register = async (req, res, next) => {
  try {
    // Allow-list ONLY these fields. Any `role` (or other privilege field)
    // sent by the client is deliberately ignored: public users cannot
    // assign themselves ADMIN. Role always defaults to USER in the model.
    const { username, email, password } = req.body;

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedUsername = String(username).trim().toLowerCase();

    const existing = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
    });
    if (existing) {
      return next(new ApiError(409, 'User already exists'));
    }

    // Password is hashed by the model's pre-save hook (bcryptjs, cost 12).
    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      password,
      role: 'USER',
    });

    setAuthCookie(res, user);
    // Rotate CSRF to a user-bound token now that the session is authenticated.
    setCsrfCookie(res, String(user._id));

    return res.status(201).json({ success: true, user: user.toPublicProfile() });
  } catch (err) {
    return next(err);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (!user) {
      await dummyCompare(password);
      return next(new ApiError(401, 'Invalid credentials'));
    }

    const match = await user.comparePassword(password);
    if (!match) {
      return next(new ApiError(401, 'Invalid credentials'));
    }

    // Inactive accounts get the same generic 401 as a wrong password (and
    // only after the password check), so activation state is never leaked
    // to unauthenticated callers. Sessions issued before deactivation are
    // rejected by authMiddleware, which re-reads isActive from the DB.
    if (user.isActive === false) {
      return next(new ApiError(401, 'Invalid credentials'));
    }

    setAuthCookie(res, user);
    setCsrfCookie(res, String(user._id));

    return res.json({ success: true, user: user.toPublicProfile() });
  } catch (err) {
    return next(err);
  }
};

const demoLogin = async (req, res, next) => {
  try {
    if (!env.DEMO_USER_EMAIL) {
      return next(new ApiError(503, 'Demo login is unavailable'));
    }

    const user = await User.findOne({ email: env.DEMO_USER_EMAIL });
    if (!user || user.isActive === false || String(user.role).toUpperCase() !== 'USER') {
      return next(new ApiError(503, 'Demo login is unavailable'));
    }

    setAuthCookie(res, user);
    setCsrfCookie(res, String(user._id));
    return res.json({ success: true, user: user.toPublicProfile() });
  } catch (err) {
    return next(err);
  }
};

// NOTE on logout semantics: this clears the cookies. The JWT itself is
// stateless, so a copy stolen before logout stays valid until it expires
// (JWT_EXPIRES_IN, default 7d) — there is no server-side denylist in this
// scope. Shortening JWT_EXPIRES_IN is the mitigation.
const logout = async (req, res, next) => {
  try {
    clearAuthCookie(res);
    clearCsrfCookie(res);
    return res.json({ success: true, message: 'Logged out' });
  } catch (err) {
    return next(err);
  }
};

// Populated by authMiddleware (DB-backed): { id, username, email, role }.
const me = async (req, res, next) => {
  try {
    if (!req.user) return next(new ApiError(401, 'Authentication required'));
    return res.json({
      success: true,
      user: {
        id: String(req.user.id),
        username: req.user.username,
        email: req.user.email,
        role: req.user.role,
      },
    });
  } catch (err) {
    return next(err);
  }
};

// Issues/refreshes the signed double-submit CSRF cookie. Safe method (GET):
// no CSRF header required to obtain a token; the token is then echoed as
// `x-csrf-token` on every mutating request. Subject binds to the logged-in
// user id when authenticated, otherwise 'anon' (protects login/register).
const csrfToken = async (req, res, next) => {
  try {
    const subject = req.user?.id ? String(req.user.id) : 'anon';
    const value = setCsrfCookie(res, subject);
    return res.json({ success: true, csrfToken: value });
  } catch (err) {
    return next(err);
  }
};

// Exported for tests / future token-versioning work; not a route.
module.exports = { register, login, demoLogin, logout, me, csrfToken, dummyCompare };
