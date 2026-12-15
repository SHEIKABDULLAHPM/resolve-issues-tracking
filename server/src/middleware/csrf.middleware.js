const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const { verifyCsrf, CSRF_HEADER } = require('../utils/csrf');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie-based auth (signed Double-Submit Cookie).
 *
 * - Safe methods (GET/HEAD/OPTIONS) are exempt.
 * - Every mutating method (POST/PUT/PATCH/DELETE) must echo the CSRF cookie
 *   value in the `x-csrf-token` header; header must exactly match the cookie
 *   AND carry a valid HMAC bound to the subject (authenticated user id when
 *   logged in, otherwise 'anon' — which still protects login/register/logout).
 * - Defence in depth: a mutating request whose Origin header is present and
 *   not in the CLIENT_ORIGINS allowlist is rejected outright. Requests with
 *   no Origin (non-browser clients, same-origin GET->POST flows that omit
 *   it) still must pass the token check above.
 *
 * Obtain a token: GET /api/auth/csrf-token (sets the cookie, returns value).
 * Login/register/logout rotate the token to the authenticated subject.
 */
function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    let normalized;
    try {
      normalized = new URL(origin).origin;
    } catch {
      return next(new ApiError(403, 'Invalid CSRF token'));
    }
    // In production with an empty allowlist, only same-host requests pass:
    // compare against Host when Origin is same-origin.
    if (env.CLIENT_ORIGINS.length > 0) {
      if (!env.CLIENT_ORIGINS.includes(normalized)) {
        return next(new ApiError(403, 'Invalid CSRF token'));
      }
    } else {
      const host = req.get('host');
      let originHost = null;
      try { originHost = new URL(origin).host; } catch { /* handled above */ }
      if (host && originHost && originHost !== host) {
        return next(new ApiError(403, 'Invalid CSRF token'));
      }
    }
  }

  const subject = req.user?.id ? String(req.user.id) : 'anon';
  if (!verifyCsrf(req, subject)) {
    const err = new ApiError(403, 'Invalid CSRF token');
    err.code = 'EBADCSRFTOKEN';
    return next(err);
  }
  return next();
}

module.exports = csrfProtection;
module.exports.csrfProtection = csrfProtection;
module.exports.CSRF_HEADER = CSRF_HEADER;
