const { body, param, query } = require('express-validator');
const { STATUSES, PRIORITIES, normalizeStatus, normalizePriority } = require('../models/issue.model');

const normalizeStatusInput = (value) => (typeof value === 'string' ? normalizeStatus(value) : value);
const normalizePriorityInput = (value) => (typeof value === 'string' ? normalizePriority(value) : value);

const issueIdParam = [
  param('id').isMongoId().withMessage('Invalid issue id'),
];

const createIssueRules = [
  body('title')
    .trim().notEmpty().withMessage('Title is required')
    .isLength({ min: 3, max: 200 }).withMessage('Title must be between 3 and 200 characters'),
  body('description').optional({ values: 'null' }).isString().withMessage('Description must be a string')
    .isLength({ max: 5000 }).withMessage('Description is too long'),
  body('priority').optional().customSanitizer(normalizePriorityInput)
    .isIn(PRIORITIES).withMessage(`Priority must be one of: ${PRIORITIES.join(', ')}`),
  body('category').optional({ values: 'null' }).isMongoId().withMessage('Invalid category id'),
  body('assignee').optional({ values: 'null' }).isMongoId().withMessage('Invalid assignee id'),
  // status/reporter are never accepted on create; service ignores them and
  // forces OPEN + reporter=actor. Stripping happens in the controller.
];

const updateIssueRules = [
  ...issueIdParam,
  body('title').optional().trim()
    .isLength({ min: 3, max: 200 }).withMessage('Title must be between 3 and 200 characters'),
  body('description').optional({ values: 'null' }).isString().withMessage('Description must be a string')
    .isLength({ max: 5000 }).withMessage('Description is too long'),
  body('category').optional({ values: 'null' }).isMongoId().withMessage('Invalid category id'),
  body('priority').optional().customSanitizer(normalizePriorityInput)
    .isIn(PRIORITIES).withMessage(`Priority must be one of: ${PRIORITIES.join(', ')}`),
  body('status').optional().customSanitizer(normalizeStatusInput)
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  body('assignee').optional({ values: 'null' }).isMongoId().withMessage('Invalid assignee id'),
];

const statusRules = [
  ...issueIdParam,
  body('status').notEmpty().withMessage('status is required')
    .customSanitizer(normalizeStatusInput)
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
];

const assignRules = [
  ...issueIdParam,
  // assignee may be an ObjectId string or explicit null (unassign, ADMIN only)
  body('assignee').exists().withMessage('assignee is required (id or null)')
    .customSanitizer((v) => (v === null || v === '' ? null : v))
    .custom((v) => v === null || /^[0-9a-fA-F]{24}$/.test(String(v))).withMessage('Invalid assignee id'),
];

const listIssueQueryRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit').optional().isInt({ min: 1, max: 1000 }).withMessage('limit must be a positive integer').toInt(),
  query('status').optional().customSanitizer(normalizeStatusInput)
    .isIn(STATUSES).withMessage(`status must be one of: ${STATUSES.join(', ')}`),
  query('priority').optional().customSanitizer(normalizePriorityInput)
    .isIn(PRIORITIES).withMessage(`priority must be one of: ${PRIORITIES.join(', ')}`),
  query('category').optional().isMongoId().withMessage('Invalid category filter'),
  query('assignee').optional().isMongoId().withMessage('Invalid assignee filter'),
  query('assignedTo').optional()
    .custom((value) => value === 'unassigned' || /^[0-9a-fA-F]{24}$/.test(String(value)))
    .withMessage('Invalid assignee filter'),
  query('creator').optional().isMongoId().withMessage('Invalid creator filter'),
  query('createdBy').optional().isMongoId().withMessage('Invalid creator filter'),
  query('reporter').optional().isMongoId().withMessage('Invalid reporter filter'),
  query('search').optional().isString().isLength({ max: 200 }).withMessage('search is too long'),
  query('sort').optional().isString()
    .matches(/^-?(createdAt|updatedAt|priority|title)$/).withMessage('Invalid sort field'),
  query('sortBy').optional().isIn(['createdAt', 'updatedAt', 'priority', 'title'])
    .withMessage('Invalid sort field'),
  query('sortOrder').optional().toLowerCase().isIn(['asc', 'desc'])
    .withMessage('sortOrder must be asc or desc'),
  query('archived').optional().isIn(['true', 'false']).withMessage('archived must be true or false'),
];

const activityQueryRules = [
  param('id').isMongoId().withMessage('Invalid issue id'),
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit').optional().isInt({ min: 1, max: 1000 }).withMessage('limit must be a positive integer').toInt(),
];

module.exports = {
  issueRules: createIssueRules, // back-compat name
  createIssueRules,
  updateIssueRules,
  statusRules,
  assignRules,
  listIssueQueryRules,
  activityQueryRules,
  issueIdParam,
};
