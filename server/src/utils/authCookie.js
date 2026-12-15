const jwt = require('jsonwebtoken');
const env = require('../config/env');

const AUTH_COOKIE = env.AUTH_COOKIE_NAME;

const unitMs = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

function expiresInMs(expiresIn = env.JWT_EXPIRES_IN) {
  const match = /^(\d+)(s|m|h|d)$/.exec(String(expiresIn).trim());
  if (!match) return 7 * unitMs.d;
  return Number(match[1]) * unitMs[match[2]];
}

/**
 * Single source of truth for the auth cookie's attributes. Set and clear MUST
 * use the same path/secure/sameSite/domain, otherwise browsers keep the old
 * cookie. Options order matches Express's res.cookie signature.
 */
function authCookieOptions(maxAge = expiresInMs()) {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE_RESOLVED,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    maxAge,
  };
}

/** Sign a JWT for `user` ({ _id|id, role }) using the required secret. No fallback. */
function signAuthToken(user) {
  const id = user._id || user.id;
  return jwt.sign({ id: String(id), role: user.role }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function verifyAuthToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}

function setAuthCookie(res, user) {
  const token = signAuthToken(user);
  res.cookie(AUTH_COOKIE, token, authCookieOptions());
  return token;
}

function clearAuthCookie(res) {
  const { maxAge, ...clearOptions } = authCookieOptions(0);
  res.clearCookie(AUTH_COOKIE, clearOptions);
}

function getAuthToken(req) {
  return req?.cookies?.[AUTH_COOKIE] || null;
}

module.exports = {
  AUTH_COOKIE,
  expiresInMs,
  authCookieOptions,
  signAuthToken,
  verifyAuthToken,
  setAuthCookie,
  clearAuthCookie,
  getAuthToken,
};
