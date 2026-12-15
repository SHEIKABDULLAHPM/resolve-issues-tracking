const Issue = require('../models/issue.model');
const { normalizeStatus } = require('../models/issue.model');

/**
 * Dashboard counts with Phase-4 semantics: canonical uppercase statuses,
 * archived issues excluded, visibility-scoped (USER: own + assigned;
 * ADMIN: global). Response shape preserved ({total, open, resolved})
 * plus canonical aliases (OPEN/RESOLVED, inProgress) for new clients.
 */
const dashboardStats = async (req, res, next) => {
  try {
    const admin = String(req.user?.role || '').toUpperCase() === 'ADMIN';
    const scope = admin
      ? { archivedAt: null }
      : { archivedAt: null, $or: [{ reporter: req.user.id }, { assignee: req.user.id }] };

    const [total, open, inProgress, resolved, closed] = await Promise.all([
      Issue.countDocuments(scope),
      Issue.countDocuments({ ...scope, status: normalizeStatus('OPEN') }),
      Issue.countDocuments({ ...scope, status: normalizeStatus('IN_PROGRESS') }),
      Issue.countDocuments({ ...scope, status: normalizeStatus('RESOLVED') }),
      Issue.countDocuments({ ...scope, status: normalizeStatus('CLOSED') }),
    ]);

    return res.json({
      success: true,
      data: {
        total,
        open,
        resolved,
        OPEN: open,
        IN_PROGRESS: inProgress,
        RESOLVED: resolved,
        CLOSED: closed,
      },
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = { dashboardStats };
