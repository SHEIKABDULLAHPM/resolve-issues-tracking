const { body } = require('express-validator');

// Username rules mirror the Mongoose schema (trim + lowercase + length +
// charset) so a request rejected here would also be rejected by the model.
const registerRules = [
  body('username')
    .trim()
    .notEmpty().withMessage('Username is required')
    .isLength({ min: 3, max: 30 }).withMessage('Username must be between 3 and 30 characters')
    .matches(/^[a-zA-Z0-9_.-]+$/).withMessage('Username may only contain letters, numbers, underscores, dots and hyphens')
    .toLowerCase(),
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Valid email is required')
    .normalizeEmail(),
  body('password')
    .notEmpty().withMessage('Password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .isLength({ max: 200 }).withMessage('Password is too long'),
  // NOTE: no `role` rule on purpose. Public registration never accepts a
  // role from the client — the controller only reads username/email/password
  // and the model defaults role to USER. Admins are created only via the
  // env-only seed script or directly in the database by an operator.
];

const loginRules = [
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Valid email is required')
    .normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required'),
];

module.exports = { registerRules, loginRules };
