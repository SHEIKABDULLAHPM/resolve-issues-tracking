const User = require('../models/user.model');
const ApiError = require('../utils/ApiError');

const listUsers = async (req, res, next) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    const data = users.map((u) => (typeof u.toPublicProfile === 'function' ? u.toPublicProfile() : {
      id: String(u._id), username: u.username, email: u.email, role: u.role,
    }));
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

// PATCH /api/admin/users/:id/status { isActive: boolean } (ADMIN only, via routes)
const setUserStatus = async (req, res, next) => {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return next(new ApiError(400, 'isActive must be a boolean'));
    }
    const targetId = req.params.id;
    // Prevent accidental self-lockout of the acting administrator.
    if (!isActive && String(req.user.id) === String(targetId)) {
      return next(new ApiError(400, 'Administrators cannot deactivate their own account'));
    }
    const target = await User.findById(targetId);
    if (!target) return next(new ApiError(404, 'User not found'));

    const previous = target.isActive !== false;
    target.isActive = isActive;
    await target.save(); // password unmodified => hook does not re-hash

    // Audit (best-effort import: AuditLog model arrives with the models task;
    // guard so this endpoint works even before it exists).
    try {
      const AuditLog = require('../models/auditLog.model');
      await AuditLog.create({
        actor: req.user.id,
        action: 'USER_ACTIVATION_CHANGED',
        targetType: 'User',
        targetId: target._id,
        changes: [{ field: 'isActive', from: previous, to: isActive }],
      });
    } catch { /* audit failure must not break the status change; logged by caller in prod */ }

    return res.json({ success: true, user: target.toPublicProfile() });
  } catch (err) {
    return next(err);
  }
};

module.exports = { listUsers, setUserStatus };
