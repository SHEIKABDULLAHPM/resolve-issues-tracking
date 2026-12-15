const router = require('express').Router({ mergeParams: true });
const { body, query } = require('express-validator');
const commentController = require('../controllers/comment.controller');
const authMiddleware = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');

// Both endpoints require authentication. CSRF applies globally to POST.
// The controller checks that the current user can access the referenced issue
// before either listing or creating comments.
router.use(authMiddleware);

router.post(
  '/',
  body('content').isString().withMessage('Content must be a string')
    .trim().notEmpty().withMessage('Content is required')
    .isLength({ max: 5000 }).withMessage('Content is too long'),
  body('issue').isMongoId().withMessage('Invalid issue id'),
  validate,
  commentController.createComment
);
router.get(
  '/',
  query('issueId').isMongoId().withMessage('Invalid issue id'),
  validate,
  commentController.getComments
);

module.exports = router;
