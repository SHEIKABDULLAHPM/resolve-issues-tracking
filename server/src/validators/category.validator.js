const { body, param } = require('express-validator');

const categoryIdParam = [param('id').isMongoId().withMessage('Invalid category id')];

const createCategoryRules = [
  body('name').trim().notEmpty().withMessage('Category name is required')
    .isLength({ min: 2, max: 80 }).withMessage('Category name must be between 2 and 80 characters'),
  body('description').optional().isString().withMessage('Description must be a string')
    .isLength({ max: 500 }).withMessage('Description is too long'),
];

const updateCategoryRules = [
  ...categoryIdParam,
  body('name').optional().trim()
    .isLength({ min: 2, max: 80 }).withMessage('Category name must be between 2 and 80 characters'),
  body('description').optional().isString().withMessage('Description must be a string')
    .isLength({ max: 500 }).withMessage('Description is too long'),
];

const categoryStatusRules = [
  ...categoryIdParam,
  body('isActive').isBoolean().withMessage('isActive must be a boolean'),
];

module.exports = { createCategoryRules, updateCategoryRules, categoryStatusRules };
