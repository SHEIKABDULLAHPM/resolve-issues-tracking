const ApiError = require('../utils/ApiError');
const { normalizeRole } = require('../models/user.model');

/**
 * Role-based authorization factory: requireRole('ADMIN') / requireRole('USER','ADMIN').
 * Must run AFTER authMiddleware (which loads the DB-backed role). Fails
 * closed: unauthenticated -> 401 (via centralized handler), wrong role -> 403.
 * Comparison is uppercase-normalized so legacy lowercase roles still work.
 */
const requireRole = (...roles) => {
  const allowed = roles.map((r) => String(r).toUpperCase());
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    const role = normalizeRole(req.user.role);
    if (!allowed.includes(role)) {
      return next(new ApiError(403, 'Forbidden: insufficient permissions'));
    }
    return next();
  };
};

// Back-compat: the file previously exported a single middleware function.
module.exports = requireRole;
module.exports.requireRole = requireRole;
