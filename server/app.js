const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const env = require('./src/config/env');
const csrfProtection = require('./src/middleware/csrf.middleware');
const authMiddleware = require('./src/middleware/auth.middleware');

const app = express();

// Security middleware
app.use(helmet());

// CORS: explicit allowlist only (never reflect any origin with credentials).
// Empty allowlist (production same-origin) => CORS middleware allows nothing
// cross-origin; same-origin requests do not need CORS. Dev defaults to the
// loopback origins resolved in config/env.js. Requests with no Origin
// (curl, tests, same-origin navigation) are passed through — CSRF/auth
// still apply.
const corsAllowlist = env.CLIENT_ORIGINS;
app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (corsAllowlist.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
  })
);

app.use(cookieParser());

// Populate req.user (when a valid auth cookie is present) BEFORE CSRF so the
// CSRF subject can bind to the authenticated user. Never rejects — protected
// routes enforce authentication explicitly via authMiddleware.
app.use(authMiddleware.optionalAuthMiddleware);

// CSRF: all state-changing methods (POST/PUT/PATCH/DELETE) require the signed
// double-submit token. Safe methods (GET/HEAD/OPTIONS) are exempt inside the
// middleware. Applied globally here so no business route can forget it.
// /api/health is GET-only, so it is unaffected.
app.use(csrfProtection);

// Rate limiting (global baseline; stricter login/register limiters live on
// the auth routes themselves).
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_TEST ? 10000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Body parsing
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Routes
app.use('/api/auth', require('./src/routes/auth.routes'));
app.use('/api/categories', require('./src/routes/category.routes'));
app.use('/api/issues', require('./src/routes/issue.routes'));
app.use('/api/comments', require('./src/routes/comment.routes'));
app.use('/api/dashboard', require('./src/routes/dashboard.routes'));
app.use('/api/admin', require('./src/routes/admin.routes'));
app.use('/api/health', require('./src/routes/health.routes'));

// 404 for unknown API paths (consistent {success:false} shape)
app.use('/api', (req, res, next) => {
  const ApiError = require('./src/utils/ApiError');
  return next(new ApiError(404, 'Not found'));
});

// Error handling (centralized)
app.use(require('./src/middleware/error.middleware'));

module.exports = app;
