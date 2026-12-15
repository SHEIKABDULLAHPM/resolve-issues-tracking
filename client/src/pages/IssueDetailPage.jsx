import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Activity, Archive, ArrowLeft, CalendarDays, Check, Edit3, MessageSquare, RotateCw, UserRound } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { adminApi } from '../api/admin.js';
import { apiErrorMessage } from '../api/client.js';
import { issuesApi } from '../api/issues.js';
import { Button, EmptyState, ErrorState, LoadingPage, PriorityBadge, SelectField, StatusBadge, TextAreaField } from '../components/ui.jsx';
import { ConfirmDialog } from '../components/Modal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { sortActivityChronologically } from '../domain/activity.js';
import { initials, issuePermissions, nextStatuses, userId } from '../domain/issue.js';
import { z } from 'zod';

const commentSchema = z.object({
  content: z.string().trim().min(1, 'Write a comment before posting.').max(5000, 'Comments are limited to 5,000 characters.'),
});

const actionLabels = {
  CREATED: 'created this issue',
  UPDATED: 'updated the issue',
  STATUS_CHANGED: 'changed the status',
  PRIORITY_CHANGED: 'changed the priority',
  CATEGORY_CHANGED: 'changed the category',
  ASSIGNED: 'assigned the issue',
  REASSIGNED: 'reassigned the issue',
  ARCHIVED: 'archived the issue',
  RESTORED: 'restored the issue',
  COMMENTED: 'commented on the issue',
};

function formatValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value).replaceAll('_', ' ');
}

function Person({ person, fallback }) {
  if (!person) return <strong>{fallback}</strong>;
  return (
    <div className="person">
      <span className="avatar">{initials(person)}</span>
      <span className="person-name"><strong>{person.username || fallback}</strong><small>{person.email || ''}</small></span>
    </div>
  );
}

function ActivityTimeline({ entries }) {
  if (!entries.length) return <EmptyState icon={Activity} title="No activity yet" description="Changes to this issue will appear here." />;
  const chronologicalEntries = sortActivityChronologically(entries);
  return (
    <div className="timeline">
      {chronologicalEntries.map((entry) => (
        <article className="timeline-item" key={entry._id}>
          <span className="timeline-icon"><Activity size={12} /></span>
          <div className="timeline-text">
            <strong>{entry.actor?.username || 'A user'}</strong> {actionLabels[entry.action] || entry.action.toLowerCase().replaceAll('_', ' ')}
            <small>{new Date(entry.createdAt).toLocaleString()}</small>
            {entry.changes?.length > 0 && (
              <div className="change-list">
                {entry.changes.map((change, index) => (
                  <span key={`${change.field}-${index}`}>{change.field.replaceAll('_', ' ')}: {formatValue(change.from)} → {formatValue(change.to)}</span>
                ))}
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export default function IssueDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();
  const [issue, setIssue] = useState(null);
  const [activity, setActivity] = useState([]);
  const [comments, setComments] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showArchive, setShowArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const isAdmin = user?.role === 'ADMIN';
  const isArchived = Boolean(issue?.archivedAt);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(commentSchema),
    defaultValues: { content: '' },
  });

  const load = useCallback(async () => {
    try {
      const [nextIssue, nextActivity, nextComments] = await Promise.all([
        issuesApi.get(id),
        issuesApi.activity(id),
        issuesApi.comments(id),
      ]);
      setIssue(nextIssue);
      setActivity(nextActivity);
      setComments(nextComments);
    } catch (loadError) {
      setError(apiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    adminApi.users().then((result) => {
      if (active) setUsers(result.filter((target) => target.isActive !== false));
    }).catch((loadError) => { if (active) notify(apiErrorMessage(loadError), 'error'); });
    return () => { active = false; };
  }, [isAdmin, notify]);

  async function changeStatus(status) {
    setBusy(true);
    try {
      await issuesApi.transition(id, status);
      notify(`Issue moved to ${status.replace('_', ' ').toLowerCase()}.`);
      await load();
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function changeAssignee(assignee) {
    setBusy(true);
    try {
      await issuesApi.assign(id, assignee || null);
      notify(assignee ? 'Issue assignment updated.' : 'Issue is now unassigned.');
      await load();
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function archiveIssue() {
    setBusy(true);
    try {
      await issuesApi.archive(id);
      notify('Issue archived.');
      navigate('/issues', { replace: true });
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
      setShowArchive(false);
    } finally {
      setBusy(false);
    }
  }

  async function restoreIssue() {
    setBusy(true);
    try {
      await issuesApi.restore(id);
      notify('Issue restored.');
      await load();
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function submitComment(values) {
    try {
      const created = await issuesApi.addComment(id, values.content);
      setComments((current) => [...current, { ...created, author: user }]);
      reset({ content: '' });
      notify('Comment added.');
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    }
  }

  if (loading) return <LoadingPage label="Loading issue details" />;
  if (error || !issue) return <ErrorState message={error || 'Issue not found.'} onRetry={() => { setError(''); setLoading(true); load(); }} />;

  const permissions = issuePermissions(issue, user);
  const allowedNextStatuses = permissions.canUpdateStatus ? nextStatuses(issue.status, permissions.admin) : [];
  const assigneeId = userId(issue.assignee);

  return (
    <>
      <div className="detail-page-heading">
        <div>
          <Link className="panel-link" to="/issues"><ArrowLeft size={14} /> Back to issues</Link>
          <h1>{issue.title}<span className="issue-id">#{issue._id.slice(-6)}</span></h1>
          <div className="heading-actions"><StatusBadge status={issue.status} /><PriorityBadge priority={issue.priority} />{isArchived && <span className="badge badge-archived">ARCHIVED</span>}</div>
        </div>
        <div className="detail-actions">
          {!isArchived && permissions.canEdit && <Link className="button button-secondary" to={`/issues/${id}/edit`}><Edit3 size={15} /> Edit issue</Link>}
          {!isArchived && permissions.canArchive && <Button variant="secondary" onClick={() => setShowArchive(true)}><Archive size={15} /> Archive</Button>}
          {isArchived && isAdmin && <Button disabled={busy} onClick={restoreIssue}><RotateCw size={15} /> Restore issue</Button>}
        </div>
      </div>
      <div className="split-detail">
        <div className="surface-stack">
          <section className="panel">
            <header className="panel-header"><div><h2>Description</h2><p>Issue report and context</p></div></header>
            <div className="panel-body"><p className="detail-description">{issue.description || 'No description was provided.'}</p></div>
          </section>

          <section className="panel">
            <header className="panel-header"><div><h2>Discussion</h2><p>{comments.length} {comments.length === 1 ? 'comment' : 'comments'}</p></div><MessageSquare size={17} color="#7b89a0" /></header>
            <div className="panel-body">
              {comments.length ? (
                <div className="comment-list">
                  {comments.map((comment) => (
                    <article className="comment" key={comment._id}>
                      <header className="comment-head">
                        <span className="avatar">{initials(comment.author)}</span>
                        <strong>{comment.author?.username || 'User'}</strong>
                        <time>{new Date(comment.createdAt).toLocaleString()}</time>
                      </header>
                      <p>{comment.content}</p>
                    </article>
                  ))}
                </div>
              ) : <p className="table-empty">No comments yet. Start the discussion.</p>}
              {!isArchived && (
                <form className="comment-form" onSubmit={handleSubmit(submitComment)} noValidate>
                  <TextAreaField id="comment" label="Add a comment" placeholder="Share an update or ask a question…" maxLength={5000} {...register('content')} error={errors.content?.message} />
                  <div className="form-actions"><Button type="submit" size="small" disabled={isSubmitting}><MessageSquare size={14} /> {isSubmitting ? 'Posting…' : 'Post comment'}</Button></div>
                </form>
              )}
              {isArchived && <p className="table-empty">This issue is archived and read-only.</p>}
            </div>
          </section>

          <section className="panel">
            <header className="panel-header"><div><h2>Activity history</h2><p>Recorded changes to this issue</p></div><Activity size={17} color="#7b89a0" /></header>
            <div className="panel-body"><ActivityTimeline entries={activity} /></div>
          </section>
        </div>

        <aside className="surface-stack">
          <section className="panel">
            <header className="panel-header"><h2>Issue details</h2></header>
            <div className="panel-body detail-meta">
              <div className="meta-item"><span>Creator</span><Person person={issue.reporter} fallback="Unknown" /></div>
              <div className="meta-item">
                <span>Assignee</span>
                {permissions.canAssign && !isArchived ? (
                  <SelectField id="assignee" aria-label="Assign issue" value={assigneeId} disabled={busy} onChange={(event) => changeAssignee(event.target.value)}>
                    <option value="">Unassigned</option>
                    {issue.assignee && !users.some((target) => target.id === assigneeId) && <option value={assigneeId} disabled>{issue.assignee.username} (inactive)</option>}
                    {users.map((target) => <option value={target.id} key={target.id}>{target.username}</option>)}
                  </SelectField>
                ) : <Person person={issue.assignee} fallback="Unassigned" />}
              </div>
              <div className="meta-item"><span>Category</span><strong>{issue.category?.name || 'Uncategorized'}</strong></div>
              <div className="meta-item"><span>Priority</span><PriorityBadge priority={issue.priority} /></div>
              <div className="meta-item"><span>Status</span><StatusBadge status={issue.status} /></div>
              <div className="meta-item"><span>Created</span><strong><CalendarDays size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />{new Date(issue.createdAt).toLocaleString()}</strong></div>
              <div className="meta-item"><span>Last updated</span><strong>{new Date(issue.updatedAt).toLocaleString()}</strong></div>
              {issue.resolvedAt && <div className="meta-item"><span>Resolved</span><strong>{new Date(issue.resolvedAt).toLocaleString()}</strong></div>}
              {issue.closedAt && <div className="meta-item"><span>Closed</span><strong>{new Date(issue.closedAt).toLocaleString()}</strong></div>}
            </div>
          </section>
          {!isArchived && allowedNextStatuses.length > 0 && (
            <section className="panel">
              <header className="panel-header"><div><h2>Update status</h2><p>Only valid next steps are available</p></div><RotateCw size={16} color="#7b89a0" /></header>
              <div className="panel-body detail-actions">
                {allowedNextStatuses.map((status) => <Button key={status} size="small" disabled={busy} onClick={() => changeStatus(status)}><Check size={14} /> {status.replace('_', ' ')}</Button>)}
              </div>
            </section>
          )}
          {!isArchived && !permissions.canUpdateStatus && !permissions.canAssign && issue.status !== 'CLOSED' && (
            <div className="metric-chip"><UserRound size={14} /> Status updates are available to the assignee.</div>
          )}
        </aside>
      </div>
      {showArchive && (
        <ConfirmDialog
          title="Archive this issue?"
          message="The issue will be removed from active lists. Administrators can restore it later."
          confirmLabel="Archive issue"
          destructive
          busy={busy}
          onClose={() => setShowArchive(false)}
          onConfirm={archiveIssue}
        />
      )}
    </>
  );
}
