const crypto = require('crypto');
const env = require('../config/env');

const CSRF_COOKIE = env.CSRF_COOKIE_NAME;
const CSRF_HEADER = env.CSRF_HEADER_NAME.toLowerCase();

/**
 * Signed Double-Submit Cookie CSRF protection.
 *
 * Cookie value: `<token>.<hmac>` where hmac = HMAC-SHA256(token + '|' + subject)
 * keyed with JWT_SECRET ('subject' is the authenticated user id when logged
 * in, otherwise the literal 'anon'). The client reads the cookie value
 * (deliberately NOT httpOnly) and echoes it in the `x-csrf-token` header.
 *
 * A cross-site attacker can force the browser to send cookies, but cannot
 * read the cookie (same-origin policy) nor forge the HMAC, so they cannot
 * produce a matching header. Verification is timing-safe on both parts.
 */

function sign(payload, subject) {
  return crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(`${payload}|${subject}`)
    .digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function issueCsrfToken(subject = 'anon') {
  const token = crypto.randomBytes(32).toString('hex');
  return `${token}.${sign(token, String(subject))}`;
}

function csrfCookieOptions() {
  return {
    httpOnly: false, // JS must read it to echo it back in the header
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE_RESOLVED,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    maxAge: expiresMs(),
  };
}

function expiresMs() {
  // CSRF cookie lives as long as the auth cookie (7d default).
  const match = /^(\d+)(s|m|h|d)$/.exec(String(env.JWT_EXPIRES_IN).trim());
  const unit = { s: 1000, m: 60e3, h: 3600e3, d: 86400e3 };
  return match ? Number(match[1]) * unit[match[2]] : 7 * 86400e3;
}

function setCsrfCookie(res, subject = 'anon') {
  const value = issueCsrfToken(subject);
  res.cookie(CSRF_COOKIE, value, csrfCookieOptions());
  return value;
}

function clearCsrfCookie(res) {
  const { maxAge, ...clearOptions } = csrfCookieOptions();
  res.clearCookie(CSRF_COOKIE, clearOptions);
}

function isValidCsrfValue(value, subject) {
  if (!value || typeof value !== 'string') return false;
  const dot = value.indexOf('.');
  if (dot <= 0) return false;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  return safeEqual(signature, sign(token, String(subject)));
}

/** Double-submit check: header must exactly match cookie, and HMAC must verify. */
function verifyCsrf(req, subject) {
  const cookieValue = req?.cookies?.[CSRF_COOKIE];
  const headerValue = req?.headers?.[CSRF_HEADER];
  if (!cookieValue || !headerValue) return false;
  if (!safeEqual(headerValue, cookieValue)) return false;
  return isValidCsrfValue(cookieValue, subject);
}

module.exports = {
  CSRF_COOKIE,
  CSRF_HEADER,
  issueCsrfToken,
  sign,
  isValidCsrfValue,
  setCsrfCookie,
  clearCsrfCookie,
  csrfCookieOptions,
  verifyCsrf,
};
