const router = require('express').Router();
const categoryController = require('../controllers/category.controller');
const authMiddleware = require('../middleware/auth.middleware');
const requireRole = require('../middleware/role.middleware');
const validate = require('../middleware/validate.middleware');
const { createCategoryRules, updateCategoryRules, categoryStatusRules } = require('../validators/category.validator');

// GET /api/categories — any authenticated user; ACTIVE categories only.
router.get('/', authMiddleware, categoryController.listCategories);

// Mutations — ADMIN only (auth + role). NO DELETE route by design:
// deactivation via PATCH /:id/status only.
router.post('/', authMiddleware, requireRole('ADMIN'), createCategoryRules, validate, categoryController.createCategory);
router.patch('/:id', authMiddleware, requireRole('ADMIN'), updateCategoryRules, validate, categoryController.updateCategory);
router.patch('/:id/status', authMiddleware, requireRole('ADMIN'), categoryStatusRules, validate, categoryController.setCategoryStatus);

module.exports = router;
