const issueService = require('../services/issue.service');
const ApiError = require('../utils/ApiError');

/**
 * Thin controllers: shaping + service calls only. All authorization,
 * field-permission and transition logic lives in issue.service.js.
 * Issue creation is allow-listed and the service always derives reporter
 * from the authenticated DB-backed identity. Updates pass through for
 * explicit field-level rejection by the service.
 */

const pick = (obj, fields) => {
  const out = {};
  for (const f of fields) if (obj?.[f] !== undefined) out[f] = obj[f];
  return out;
};

const listIssues = async (req, res, next) => {
  try {
    const result = await issueService.listIssues(req.user, pick(req.query, [
      'page', 'limit', 'search', 'status', 'priority', 'category', 'assignee', 'assignedTo',
      'creator', 'createdBy', 'reporter', 'sort', 'sortBy', 'sortOrder', 'archived',
    ]));
    return res.json({ success: true, data: result.data, pagination: result.pagination });
  } catch (err) { return next(err); }
};

const createIssue = async (req, res, next) => {
  try {
    const data = pick(req.body, ['title', 'description', 'priority', 'category', 'assignee']);
    const issue = await issueService.createIssue(req.user, data);
    return res.status(201).json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const getIssue = async (req, res, next) => {
  try {
    const issue = await issueService.getIssue(req.user, req.params.id);
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

// PATCH /api/issues/:id — field-level permissions enforced in the service;
// the full patch is passed through so forbidden-field attempts surface as
// 403s rather than being swallowed.
const updateIssue = async (req, res, next) => {
  try {
    const issue = await issueService.updateIssue(req.user, req.params.id, req.body || {});
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const transitionStatus = async (req, res, next) => {
  try {
    const issue = await issueService.transitionStatus(req.user, req.params.id, req.body?.status);
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const assignIssue = async (req, res, next) => {
  try {
    const has = req.body && Object.prototype.hasOwnProperty.call(req.body, 'assignee');
    if (!has) return next(new ApiError(400, 'assignee is required (id or null)'));
    const issue = await issueService.assignIssue(req.user, req.params.id, req.body.assignee);
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const archiveIssue = async (req, res, next) => {
  try {
    const issue = await issueService.archiveIssue(req.user, req.params.id);
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const restoreIssue = async (req, res, next) => {
  try {
    const issue = await issueService.restoreIssue(req.user, req.params.id);
    return res.json({ success: true, data: issue });
  } catch (err) { return next(err); }
};

const listActivity = async (req, res, next) => {
  try {
    const result = await issueService.listActivity(req.user, req.params.id, pick(req.query, ['page', 'limit']));
    return res.json({ success: true, data: result.data, pagination: result.pagination });
  } catch (err) { return next(err); }
};

module.exports = {
  listIssues, createIssue, getIssue, updateIssue,
  transitionStatus, assignIssue, archiveIssue, restoreIssue, listActivity,
};
