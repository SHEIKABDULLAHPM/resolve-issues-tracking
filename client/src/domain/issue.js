export const issueId = (issue) => String(issue?._id || issue?.id || '');
export const userId = (user) => String(typeof user === 'string' ? user : user?._id || user?.id || '');
export const categoryId = (category) => String(category?._id || category?.id || '');

export function issuePermissions(issue, user) {
  const admin = user?.role === 'ADMIN';
  const reporter = userId(issue?.reporter) === userId(user);
  const assignee = userId(issue?.assignee) === userId(user);
  const editableByCreator = reporter && issue?.status === 'OPEN' && !issue?.assignee;
  return {
    admin,
    canEdit: admin || editableByCreator,
    canArchive: admin || editableByCreator,
    canUpdateStatus: admin || assignee,
    canAssign: admin,
  };
}

export function nextStatuses(status, isAdmin) {
  const transitions = {
    OPEN: ['IN_PROGRESS'],
    IN_PROGRESS: ['RESOLVED'],
    RESOLVED: ['IN_PROGRESS', 'CLOSED'],
    CLOSED: isAdmin ? ['OPEN'] : [],
  };
  return transitions[status] || [];
}

export function initials(user) {
  const name = user?.username || user?.email || '?';
  return name.slice(0, 2).toUpperCase();
}
