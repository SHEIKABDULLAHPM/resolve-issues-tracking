const router = require('express').Router();
const { param, body } = require('express-validator');
const adminController = require('../controllers/admin.controller');
const authMiddleware = require('../middleware/auth.middleware');
const requireRole = require('../middleware/role.middleware');
const validate = require('../middleware/validate.middleware');

// Every admin endpoint: authenticated AND ADMIN role (DB-backed role).
// CSRF additionally applies to any future mutating admin routes via app.js.
router.use(authMiddleware, requireRole('ADMIN'));

router.get('/users', adminController.listUsers);

// ADMIN category listing (all categories incl. inactive) lives here so the
// public category surface stays under /api/categories.
const categoryController = require('../controllers/category.controller');
router.get('/categories', categoryController.listAllCategories);

router.patch(
  '/users/:id/status',
  param('id').isMongoId().withMessage('Invalid user id'),
  body('isActive').isBoolean().withMessage('isActive must be a boolean'),
  validate,
  adminController.setUserStatus
);

module.exports = router;
