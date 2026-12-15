const ApiError = require('../utils/ApiError');
const env = require('../config/env');

/**
 * Centralized error handler. Preserves the existing response shape
 * ({ success:false, message }) and adds an `errors[]` field when present
 * (validation). Maps well-known errors so controllers/middleware only ever
 * throw ApiErrors or raw errors and this layer decides the HTTP result:
 *   Mongoose ValidationError      -> 400 (with per-field errors)
 *   Mongo duplicate key (11000)   -> 409 (no field leakage beyond the key name)
 *   Mongoose CastError            -> 400
 *   JWT invalid/expired           -> 401
 *   Malformed JSON body           -> 400
 * 5xx detail/stack is logged server-side only; in production the client
 * message is generic. In development the original message is kept for
 * debuggability (still no stack in the body).
 */
const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';
  let errors = err.errors;

  // express-rate-limit / body-parser style errors already carry statusCode.
  if (err.name === 'ValidationError' && err.errors) {
    statusCode = 400;
    const fields = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    errors = fields;
    message = fields[0]?.message || 'Validation failed';
  } else if (err.code === 11000) {
    statusCode = 409;
    const field = err.keyPattern ? Object.keys(err.keyPattern)[0] : null;
    message = field ? `${field} already exists` : 'Resource already exists';
    errors = field ? [{ field, message }] : undefined;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid value for ${err.path || 'field'}`;
    errors = [{ field: err.path || 'id', message }];
  } else if (
    err.name === 'JsonWebTokenError' ||
    err.name === 'TokenExpiredError' ||
    err.name === 'NotBeforeError'
  ) {
    statusCode = 401;
    message = 'Invalid or expired token';
  } else if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    statusCode = 400;
    message = 'Malformed JSON body';
  }

  if (statusCode >= 500) {
    console.error(err.stack || err);
  }

  const body = {
    success: false,
    message: statusCode >= 500 && env.IS_PRODUCTION ? 'Internal Server Error' : message,
  };
  if (errors && errors.length) body.errors = errors;

  return res.status(statusCode).json(body);
};

module.exports = errorHandler;
