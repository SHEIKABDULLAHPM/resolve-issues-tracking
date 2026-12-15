const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

/**
 * Shared handler for express-validator chains: collects all field errors
 * into one consistent 400 response ({ success:false, message, errors[] })
 * instead of each route inventing its own shape.
 */
function validate(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();

  const fields = errors.array().map((e) => ({
    field: e.path || e.param || 'unknown',
    message: e.msg,
  }));
  const message = fields[0] ? fields[0].message : 'Validation failed';
  const err = new ApiError(400, message);
  err.errors = fields;
  return next(err);
}

module.exports = validate;
