const User = require('../models/user.model');
const ApiError = require('../utils/ApiError');
const { getAuthToken, verifyAuthToken } = require('../utils/authCookie');
const { normalizeRole } = require('../models/user.model');

/**
 * Authentication middleware — HTTP-only cookie JWT ONLY.
 *
 * The Authorization header / token-in-body flow is removed. The token is
 * read solely from the httpOnly cookie, verified, and then the user is
 * loaded from MongoDB so that deleted users and role demotions take effect
 * immediately (the role in the token alone is never trusted).
 *
 * Attaches req.user = { id, username, email, role } — no password — matching
 * the shape existing controllers already use (`req.user.id`).
 * Missing/invalid sessions return 401; operational failures are preserved
 * for the centralized error handler.
 */
const authMiddleware = async (req, res, next) => {
  try {
    const token = getAuthToken(req);
    if (!token) {
      return next(new ApiError(401, 'Authentication required'));
    }

    let decoded;
    try {
      decoded = verifyAuthToken(token);
    } catch {
      return next(new ApiError(401, 'Invalid or expired token'));
    }

    const userId = decoded.id || decoded._id || decoded.sub;
    if (!userId) {
      return next(new ApiError(401, 'Invalid or expired token'));
    }

    const user = await User.findById(userId).select('-password');
    if (!user) {
      return next(new ApiError(401, 'Invalid or expired token'));
    }
    if (user.isActive === false) {
      return next(new ApiError(401, 'Account is inactive'));
    }

    req.user = {
      id: String(user._id),
      username: user.username,
      email: user.email,
      role: normalizeRole(user.role) || 'USER',
    };
    return next();
  } catch (err) {
    // Token failures are handled above; preserve operational errors for the
    // centralized 500 handler instead of reporting them as invalid tokens.
    return next(err);
  }
};

/**
 * Optional-auth variant: populates req.user when a valid cookie is present,
 * but never rejects. Used where behaviour differs for guests vs members
 * (e.g. binding the CSRF subject). Protected routes use authMiddleware.
 */
const optionalAuthMiddleware = async (req, res, next) => {
  try {
    const token = getAuthToken(req);
    if (!token) return next();
    const decoded = verifyAuthToken(token);
    const userId = decoded.id || decoded._id || decoded.sub;
    if (!userId) return next();
    const user = await User.findById(userId).select('-password');
    if (user && user.isActive !== false) {
      req.user = {
        id: String(user._id),
        username: user.username,
        email: user.email,
        role: normalizeRole(user.role) || 'USER',
      };
    }
    return next();
  } catch {
    return next();
  }
};

module.exports = authMiddleware;
module.exports.authMiddleware = authMiddleware;
module.exports.optionalAuthMiddleware = optionalAuthMiddleware;
