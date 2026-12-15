const rateLimit = require('express-rate-limit');
const env = require('../config/env');

/**
 * Rate limiters. The global limiter stays in app.js. These stricter ones
 * guard credential endpoints against brute force / credential stuffing.
 *
 * Test mode: generous limits so the integration suite's many logins are not
 * flaky (the suite exercises rate limiting separately only via config, not
 * by hammering). Production defaults: login 5/15min/IP, register 5/15min/IP.
 * Override with AUTH_RATE_LIMIT_WINDOW_MS / AUTH_RATE_LIMIT_MAX if needed.
 */
const windowMs = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
const max = env.IS_TEST ? 10000 : Number(process.env.AUTH_RATE_LIMIT_MAX) || 5;

const base = {
  windowMs,
  standardHeaders: true,
  legacyHeaders: false,
};

const loginLimiter = rateLimit({
  ...base,
  max,
  message: { success: false, message: 'Too many login attempts, please try again later' },
});

const registerLimiter = rateLimit({
  ...base,
  max: env.IS_TEST ? 10000 : Math.max(max, 5),
  message: { success: false, message: 'Too many registration attempts, please try again later' },
});

// Forgot/reset endpoints (future) share the login budget by default.
const authLimiter = loginLimiter;

module.exports = { loginLimiter, registerLimiter, authLimiter };
