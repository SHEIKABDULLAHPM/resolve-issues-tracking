const mongoose = require('mongoose');
const Issue = require('../models/issue.model');
const User = require('../models/user.model');
const Category = require('../models/category.model');
const Activity = require('../models/activity.model');
const ApiError = require('../utils/ApiError');
const { withTransaction } = require('../utils/transactions');
const activityService = require('./activity.service');
const { STATUSES, PRIORITIES, normalizeStatus, normalizePriority } = require('../models/issue.model');

const TRANSITIONS = {
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['RESOLVED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: ['OPEN'], // ADMIN only (enforced in assertTransition)
};

const SORTABLE_FIELDS = ['createdAt', 'updatedAt', 'priority', 'title'];
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 10;

// Fields a non-admin creator may edit on their own OPEN + unassigned issue.
const CREATOR_EDITABLE = new Set(['title', 'description', 'category']);
// Every field name that must never be mass-assigned from the request body.
const FORBIDDEN_FIELDS = new Set([
  'reporter', 'creator', 'createdBy', 'archivedAt', 'archivedBy',
  'statusBeforeArchive', 'resolvedAt', 'closedAt', 'createdAt', 'updatedAt', '_id', 'id',
]);

const isAdmin = (actor) => String(actor?.role || '').toUpperCase() === 'ADMIN';
const isObjectId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertTransition(from, to, actor) {
  const allowed = TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new ApiError(400, `Invalid status transition from ${from} to ${to}`);
  }
  if (from === 'CLOSED' && to === 'OPEN' && !isAdmin(actor)) {
    throw new ApiError(403, 'Only an administrator can reopen a closed issue');
  }
}

/** Apply resolvedAt/closedAt bookkeeping for a status change (pure, on a doc). */
function applyStatusTimestamps(doc, from, to) {
  const now = new Date();
  if (to === 'RESOLVED' && from !== 'RESOLVED') doc.resolvedAt = now;
  if (from === 'RESOLVED' && to === 'IN_PROGRESS') doc.resolvedAt = null;
  if (to === 'CLOSED') doc.closedAt = now;
  if (from === 'CLOSED' && to === 'OPEN') { doc.closedAt = null; doc.resolvedAt = null; }
}

/**
 * Visibility predicate (single source of truth — list, get, activity and
 * mutations all use it):
 *   ADMIN            -> every issue (archived only when explicitly requested)
 *   USER reporter    -> own issues
 *   USER assignee    -> assigned issues
 * Archived issues are invisible to USERs on standard endpoints (404).
 * Returns a Mongo filter fragment to AND into queries.
 * NOTE: `includeArchived` means "archived ONLY" (admin archived listing),
 * not "archived plus everything" — the default (false) excludes archived.
 */
function visibilityFilter(actor, { includeArchived = false } = {}) {
  const filter = {};
  filter.archivedAt = includeArchived ? { $ne: null } : null;
  if (!isAdmin(actor)) {
    filter.$or = [{ reporter: actor.id }, { assignee: actor.id }];
  }
  return filter;
}

function assertVisible(issue, actor) {
  if (!issue) throw new ApiError(404, 'Issue not found');
  const archived = Boolean(issue.archivedAt);
  const visible = isAdmin(actor)
    || String(issue.reporter) === String(actor.id)
    || String(issue.assignee || '') === String(actor.id);
  if (!visible) throw new ApiError(404, 'Issue not found'); // no existence oracle
  if (archived && !isAdmin(actor)) throw new ApiError(404, 'Issue not found');
  return issue;
}

async function assertAssignableUser(userId) {
  if (userId === null || userId === undefined || userId === '') return null;
  if (!isObjectId(userId)) throw new ApiError(400, 'Invalid assignee id');
  const user = await User.findById(userId).select('isActive');
  if (!user) throw new ApiError(400, 'Assignee user not found');
  if (user.isActive === false) throw new ApiError(400, 'Cannot assign issues to an inactive user');
  return String(user._id);
}

async function assertActiveCategory(categoryId, { allowNull = true } = {}) {
  if (categoryId === null || categoryId === undefined || categoryId === '') {
    if (allowNull) return null;
    throw new ApiError(400, 'Category is required');
  }
  if (!isObjectId(categoryId)) throw new ApiError(400, 'Invalid category id');
  const category = await Category.findById(categoryId);
  if (!category) throw new ApiError(404, 'Category not found');
  if (!category.isActive) throw new ApiError(400, 'Category is inactive and cannot be selected');
  return String(category._id);
}

async function findIssueOr404(id) {
  if (!isObjectId(id)) throw new ApiError(400, 'Invalid issue id');
  const issue = await Issue.findById(id);
  if (!issue) throw new ApiError(404, 'Issue not found');
  return issue;
}

function populated(query) {
  return query
    .populate('reporter', 'username email role isActive')
    .populate('assignee', 'username email role isActive')
    .populate('category', 'name description isActive')
    .populate('archivedBy', 'username email');
}

/**
 * Create an issue. Reporter is ALWAYS the actor (never client input);
 * status always starts OPEN. `options._failActivityForTest` injects an
 * activity-write failure to prove transaction rollback.
 */
async function createIssue(actor, data, options = {}) {
  const categoryId = await assertActiveCategory(data.category ?? null);
  if (data.assignee && !isAdmin(actor)) {
    throw new ApiError(403, 'Only administrators can assign issues');
  }
  const assigneeId = data.assignee ? await assertAssignableUser(data.assignee) : null;

  const doc = {
    title: String(data.title).trim(),
    description: data.description ? String(data.description).trim() : '',
    priority: data.priority ? normalizePriority(data.priority) : 'MEDIUM',
    category: categoryId,
    assignee: assigneeId,
    reporter: actor.id,
    status: 'OPEN',
  };

  return withTransaction(async (session) => {
    const [created] = await Issue.create([doc], session ? { session } : undefined);
    const changes = [
      { field: 'status', from: null, to: 'OPEN' },
      { field: 'priority', from: null, to: created.priority },
      { field: 'category', from: null, to: created.category ? String(created.category) : null },
      { field: 'assignee', from: null, to: created.assignee ? String(created.assignee) : null },
    ];
    await activityService.record({
      session, issue: created._id, actor: actor.id, action: 'CREATED', changes,
      _failForTest: Boolean(options._failActivityForTest),
    });
    if (created.assignee) {
      await activityService.record({
        session,
        issue: created._id,
        actor: actor.id,
        action: 'ASSIGNED',
        changes: [{ field: 'assignee', from: null, to: String(created.assignee) }],
      });
    }
    return populated(Issue.findById(created._id).session(session));
  }, options.transactionOptions);
}

// Back-compat export name from the previous stub service.
const createIssueService = (actorOrData, maybeData, maybeOptions) =>
  (maybeData !== undefined
    ? createIssue(actorOrData, maybeData, maybeOptions || {})
    : createIssue(actorOrData.actor || actorOrData, actorOrData.data || actorOrData, {}));

async function listIssues(actor, query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(query.limit, 10) || DEFAULT_LIMIT));
  if (query.assignee && query.assignedTo && String(query.assignee) !== String(query.assignedTo)) {
    throw new ApiError(400, 'Use only one assignee filter');
  }
  const assigneeFilter = query.assignedTo ?? query.assignee;

  const includeArchived = query.archived === 'true' && isAdmin(actor);
  // Build filter fragments array (visibility $or must coexist with other
  // $or clauses from search regex). Archived scoping is expressed as an
  // explicit clause so archived=true for ADMIN returns ONLY archived docs.
  const clauses = [];
  if (!isAdmin(actor)) clauses.push({ $or: [{ reporter: actor.id }, { assignee: actor.id }] });
  clauses.push(includeArchived ? { archivedAt: { $ne: null } } : { archivedAt: null });

  if (query.status) clauses.push({ status: normalizeStatus(query.status) });
  if (query.priority) clauses.push({ priority: normalizePriority(query.priority) });
  if (query.category) {
    if (!isObjectId(query.category)) throw new ApiError(400, 'Invalid category filter');
    clauses.push({ category: query.category });
  }
  if (assigneeFilter) {
    if (assigneeFilter === 'unassigned') {
      clauses.push({ assignee: null });
    } else {
      if (!isObjectId(assigneeFilter)) throw new ApiError(400, 'Invalid assignee filter');
      clauses.push({ assignee: assigneeFilter });
    }
  }
  const creatorKeys = ['createdBy', 'creator', 'reporter']
    .filter((key) => query[key] !== undefined && query[key] !== '');
  if (creatorKeys.length > 1) throw new ApiError(400, 'Use only one creator filter');
  if (creatorKeys.length === 1) {
    const key = creatorKeys[0];
    if (key !== 'reporter' && !isAdmin(actor)) {
      throw new ApiError(403, 'Only administrators can filter by creator');
    }
    if (!isObjectId(query[key])) throw new ApiError(400, 'Invalid creator filter');
    clauses.push({ reporter: query[key] });
  }
  if (query.search) {
    const safe = escapeRegExp(String(query.search).trim()).slice(0, 200);
    if (safe) clauses.push({ $or: [{ title: { $regex: safe, $options: 'i' } }, { description: { $regex: safe, $options: 'i' } }] });
  }

  const mongoFilter = clauses.length === 1 ? clauses[0] : { $and: clauses };

  let sort = { createdAt: -1 };
  if (query.sortOrder && !['asc', 'desc'].includes(String(query.sortOrder).toLowerCase())) {
    throw new ApiError(400, 'sortOrder must be asc or desc');
  }
  if (query.sortOrder && !query.sortBy) {
    throw new ApiError(400, 'sortOrder requires sortBy');
  }
  if (query.sortBy || query.sort) {
    if (query.sortBy && query.sort) throw new ApiError(400, 'Use either sort or sortBy, not both');
    const rawSort = query.sortBy || query.sort;
    const desc = query.sortOrder
      ? String(query.sortOrder).toLowerCase() === 'desc'
      : String(rawSort).startsWith('-');
    const field = query.sortBy ? String(query.sortBy) : (desc ? String(rawSort).slice(1) : String(rawSort));
    if (!SORTABLE_FIELDS.includes(field)) {
      throw new ApiError(400, `Invalid sort field. Allowed: ${SORTABLE_FIELDS.join(', ')}`);
    }
    sort = { [field]: desc ? -1 : 1 };
  }

  const [total, docs] = await Promise.all([
    Issue.countDocuments(mongoFilter),
    populated(Issue.find(mongoFilter).sort(sort).skip((page - 1) * limit).limit(limit)),
  ]);

  return {
    data: docs,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

async function getIssue(actor, id) {
  const issue = await findIssueOr404(id);
  assertVisible(issue, actor);
  const [doc] = await Promise.all([populated(Issue.findById(issue._id))]);
  return doc;
}

/**
 * Generic edit (PATCH /:id). Field-level permissions:
 *  - ADMIN: title/description/category/priority (+status handled by the
 *    status endpoint semantics — if `status` present here it still goes
 *    through assertTransition).
 *  - USER creator on own OPEN unassigned issue: title/description/category ONLY.
 *  - USER assignee: no edit access here (status endpoint only).
 * Any other field present in the patch -> 403 ForbiddenFields (never silently applied).
 */
async function updateIssue(actor, id, patch = {}) {
  const issue = await findIssueOr404(id);
  assertVisible(issue, actor);
  if (issue.archivedAt && !isAdmin(actor)) throw new ApiError(404, 'Issue not found');

  const requested = Object.keys(patch).filter((k) => patch[k] !== undefined);
  const forbidden = requested.filter((k) => FORBIDDEN_FIELDS.has(k));
  if (forbidden.length) {
    throw new ApiError(403, `Fields cannot be modified: ${forbidden.join(', ')}`);
  }

  const admin = isAdmin(actor);
  const isCreator = String(issue.reporter) === String(actor.id);
  const isAssignee = issue.assignee && String(issue.assignee) === String(actor.id);

  if (!admin) {
    if (!isCreator) {
      throw new ApiError(403, isAssignee
        ? 'Assignees may only update issue status'
        : 'You do not have permission to edit this issue');
    }
    if (issue.status !== 'OPEN' || issue.assignee) {
      throw new ApiError(403, 'Creators may only edit their own OPEN, unassigned issues');
    }
    const illegal = requested.filter((k) => !CREATOR_EDITABLE.has(k) && k !== 'status');
    // `status` for a creator is also forbidden here (must use status endpoint rules);
    // treat any non-editable field identically:
    const illegalAll = requested.filter((k) => !CREATOR_EDITABLE.has(k));
    if (illegalAll.length) {
      throw new ApiError(403, `Creators cannot modify fields: ${illegalAll.join(', ')}`);
    }
    void illegal;
  }

  // Validate/normalize candidate values before any write.
  const updates = {};
  if ('title' in patch) updates.title = String(patch.title).trim();
  if ('description' in patch) updates.description = patch.description === null ? '' : String(patch.description).trim();
  if ('category' in patch) updates.category = await assertActiveCategory(patch.category);
  if ('priority' in patch) {
    if (!admin) throw new ApiError(403, 'Creators cannot modify fields: priority');
    updates.priority = normalizePriority(patch.priority);
    if (!PRIORITIES.includes(updates.priority)) throw new ApiError(400, 'Invalid priority');
  }
  let statusChange = null;
  if ('status' in patch) {
    if (!admin) throw new ApiError(403, 'Creators cannot modify fields: status');
    const to = normalizeStatus(patch.status);
    if (!STATUSES.includes(to)) throw new ApiError(400, 'Invalid status');
    assertTransition(issue.status, to, actor);
    statusChange = to;
  }
  if ('assignee' in patch) {
    throw new ApiError(403, 'Use the assign endpoint to change assignment');
  }
  const unknown = requested.filter((k) => !['title', 'description', 'category', 'priority', 'status'].includes(k));
  if (unknown.length) throw new ApiError(403, `Fields cannot be modified: ${unknown.join(', ')}`);

  const before = activityService.snapshotIssue(issue);

  return withTransaction(async (session) => {
    for (const [k, v] of Object.entries(updates)) issue[k] = v;
    if (statusChange) {
      applyStatusTimestamps(issue, issue.status, statusChange);
      issue.status = statusChange;
    }
    await issue.save({ session });
    const after = activityService.snapshotIssue(issue);
    const changes = activityService.diffChanges(before, after, activityService.TRACKED_FIELDS);
    if (changes.length) {
      const action = statusChange ? 'STATUS_CHANGED'
        : changes.some((c) => c.field === 'priority') ? 'PRIORITY_CHANGED'
        : changes.some((c) => c.field === 'category') ? 'CATEGORY_CHANGED'
        : 'UPDATED';
      // Activity semantics: record the FULL diff under the primary action
      // (e.g. an admin title+priority edit yields PRIORITY_CHANGED carrying
      // both changes) rather than a partial subset that would silently
      // drop fields from history. Tests assert on the full diff.
      await activityService.record({ session, issue: issue._id, actor: actor.id, action, changes });
    }
    return populated(Issue.findById(issue._id).session(session));
  });
}

async function transitionStatus(actor, id, toRaw) {
  const issue = await findIssueOr404(id);
  assertVisible(issue, actor);
  if (issue.archivedAt) throw new ApiError(400, 'Cannot change status of an archived issue');
  const to = normalizeStatus(toRaw);
  if (!STATUSES.includes(to)) throw new ApiError(400, 'Invalid status');
  if (issue.status === to) throw new ApiError(400, `Issue is already ${to}`);

  const admin = isAdmin(actor);
  const isAssignee = issue.assignee && String(issue.assignee) === String(actor.id);
  const isCreator = String(issue.reporter) === String(actor.id);
  if (!admin && !isAssignee) {
    // Creators cannot self-transition except via the same rule set as assignees:
    // spec grants status updates to assignees (and admins). Creator-as-assignee
    // is covered by isAssignee. Everyone else -> 403.
    throw new ApiError(403, 'Only the assignee or an administrator may update status');
  }
  void isCreator;
  assertTransition(issue.status, to, actor);

  const before = activityService.snapshotIssue(issue);
  const from = issue.status;
  return withTransaction(async (session) => {
    applyStatusTimestamps(issue, from, to);
    issue.status = to;
    await issue.save({ session });
    const after = activityService.snapshotIssue(issue);
    await activityService.record({
      session, issue: issue._id, actor: actor.id, action: 'STATUS_CHANGED',
      changes: activityService.diffChanges(before, after, ['status']),
    });
    return populated(Issue.findById(issue._id).session(session));
  });
}

async function assignIssue(actor, id, assigneeIdRaw) {
  if (!isAdmin(actor)) throw new ApiError(403, 'Only administrators can assign issues');
  const issue = await findIssueOr404(id);
  if (issue.archivedAt) throw new ApiError(400, 'Cannot assign an archived issue');

  const target = assigneeIdRaw === null ? null : await assertAssignableUser(assigneeIdRaw);
  const previous = issue.assignee ? String(issue.assignee) : null;
  if (previous === target) {
    return populated(Issue.findById(issue._id)); // no-op: no activity noise
  }
  const action = previous ? 'REASSIGNED' : 'ASSIGNED';
  return withTransaction(async (session) => {
    issue.assignee = target;
    await issue.save({ session });
    await activityService.record({
      session, issue: issue._id, actor: actor.id, action,
      changes: [{ field: 'assignee', from: previous, to: target }],
    });
    return populated(Issue.findById(issue._id).session(session));
  });
}

async function archiveIssue(actor, id) {
  const issue = await findIssueOr404(id);
  assertVisible(issue, actor);
  const admin = isAdmin(actor);
  if (!admin) {
    const isCreator = String(issue.reporter) === String(actor.id);
    if (!isCreator || issue.status !== 'OPEN' || issue.assignee) {
      throw new ApiError(403, 'Users may only archive their own OPEN, unassigned issues');
    }
  }
  if (issue.archivedAt) throw new ApiError(400, 'Issue is already archived');

  const beforeStatus = issue.status;
  return withTransaction(async (session) => {
    issue.statusBeforeArchive = beforeStatus;
    issue.archivedAt = new Date();
    issue.archivedBy = actor.id;
    await issue.save({ session });
    await activityService.record({
      session, issue: issue._id, actor: actor.id, action: 'ARCHIVED',
      changes: [{ field: 'archivedAt', from: null, to: issue.archivedAt.toISOString() }],
      details: `Archived from status ${beforeStatus}`,
    });
    return populated(Issue.findById(issue._id).session(session));
  });
}

async function restoreIssue(actor, id) {
  if (!isAdmin(actor)) throw new ApiError(403, 'Only administrators can restore archived issues');
  const issue = await findIssueOr404(id);
  if (!issue.archivedAt) throw new ApiError(400, 'Issue is not archived');

  // Explicit handling: restoring onto an inactive category is blocked (409).
  // An admin must reactivate the category or recategorize the issue first.
  if (issue.category) {
    const category = await Category.findById(issue.category);
    if (category && !category.isActive) {
      throw new ApiError(409, 'Cannot restore issue: its category is inactive. Reactivate the category or recategorize the issue first.');
    }
  }
  const restoreTo = issue.statusBeforeArchive && STATUSES.includes(issue.statusBeforeArchive)
    ? issue.statusBeforeArchive : 'OPEN';
  const archivedAtBefore = issue.archivedAt;

  return withTransaction(async (session) => {
    issue.status = restoreTo;
    issue.archivedAt = null;
    issue.archivedBy = null;
    issue.statusBeforeArchive = null;
    await issue.save({ session });
    await activityService.record({
      session, issue: issue._id, actor: actor.id, action: 'RESTORED',
      changes: [
        { field: 'archivedAt', from: archivedAtBefore ? archivedAtBefore.toISOString() : null, to: null },
        { field: 'status', from: 'ARCHIVED', to: restoreTo },
      ],
      details: `Restored to ${restoreTo}`,
    });
    return populated(Issue.findById(issue._id).session(session));
  });
}

async function listActivity(actor, issueId, query = {}) {
  const issue = await findIssueOr404(issueId);
  assertVisible(issue, actor);
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(query.limit, 10) || DEFAULT_LIMIT));
  const filter = { issue: issue._id };
  const [total, docs] = await Promise.all([
    Activity.countDocuments(filter),
    Activity.find(filter)
      .populate('actor', 'username email role')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);
  return { data: docs, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

module.exports = {
  createIssue,
  createIssueService,
  listIssues,
  getIssue,
  updateIssue,
  transitionStatus,
  assignIssue,
  archiveIssue,
  restoreIssue,
  listActivity,
  // Exported for tests / reuse
  TRANSITIONS,
  assertTransition,
  applyStatusTimestamps,
  visibilityFilter,
  assertVisible,
  assertAssignableUser,
  assertActiveCategory,
  SORTABLE_FIELDS,
  MAX_LIMIT,
};
