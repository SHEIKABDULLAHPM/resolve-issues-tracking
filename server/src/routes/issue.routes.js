const router = require('express').Router();
const issueController = require('../controllers/issue.controller');
const authMiddleware = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');
const {
  createIssueRules, updateIssueRules, statusRules, assignRules,
  listIssueQueryRules, activityQueryRules, issueIdParam,
} = require('../validators/issue.validator');

// All issue endpoints require authentication (DB-backed cookie identity).
// CSRF is enforced globally in app.js for mutating methods.
// Field-level permissions + visibility live in issue.service.js.
router.use(authMiddleware);

router.get('/', listIssueQueryRules, validate, issueController.listIssues);
router.post('/', createIssueRules, validate, issueController.createIssue);
router.get('/:id', issueIdParam, validate, issueController.getIssue);
router.patch('/:id', updateIssueRules, validate, issueController.updateIssue);
router.patch('/:id/status', statusRules, validate, issueController.transitionStatus);
router.patch('/:id/assign', assignRules, validate, issueController.assignIssue);
router.patch('/:id/archive', issueIdParam, validate, issueController.archiveIssue);
router.patch('/:id/restore', issueIdParam, validate, issueController.restoreIssue);
router.get('/:id/activity', activityQueryRules, validate, issueController.listActivity);

// Deprecated alias: DELETE performs SOFT ARCHIVAL under the same
// permissions as PATCH /:id/archive. Hard deletion does not exist.
router.delete('/:id', issueIdParam, validate, issueController.archiveIssue);

module.exports = router;
