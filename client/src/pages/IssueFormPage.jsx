import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { adminApi } from '../api/admin.js';
import { apiErrorMessage } from '../api/client.js';
import { issuesApi } from '../api/issues.js';
import { Button, ErrorState, Field, LoadingPage, SelectField, TextAreaField } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { categoryId, issuePermissions, userId } from '../domain/issue.js';

const schema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200, 'Title must be 200 characters or fewer'),
  description: z.string().max(5000, 'Description is too long'),
  category: z.string(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  assignee: z.string().optional(),
});

export default function IssueFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [issue, setIssue] = useState(null);
  const [categories, setCategories] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState('');
  const isAdmin = user?.role === 'ADMIN';
  const defaults = useMemo(() => ({
    title: '', description: '', category: '', priority: 'MEDIUM', assignee: '',
  }), []);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });

  useEffect(() => {
    let active = true;
    const requests = [adminApi.activeCategories()];
    if (isAdmin) requests.push(adminApi.users());
    if (editing) requests.push(issuesApi.get(id));
    Promise.all(requests).then((results) => {
      if (!active) return;
      setCategories(results[0]);
      if (isAdmin) setUsers(results[1].filter((target) => target.isActive !== false));
      const loadedIssue = editing ? results[isAdmin ? 2 : 1] : null;
      if (loadedIssue) {
        setIssue(loadedIssue);
        reset({
          title: loadedIssue.title || '',
          description: loadedIssue.description || '',
          category: categoryId(loadedIssue.category),
          priority: loadedIssue.priority || 'MEDIUM',
          assignee: userId(loadedIssue.assignee),
        });
        if (!issuePermissions(loadedIssue, user).canEdit) {
          setLoadError('You do not have permission to edit this issue.');
        }
      }
    }).catch((error) => { if (active) setLoadError(apiErrorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [editing, id, isAdmin, reset, user]);

  async function submit(values) {
    const payload = {
      title: values.title,
      description: values.description,
    };
    if (!editing || values.category !== categoryId(issue?.category)) {
      if (values.category) payload.category = values.category;
      else if (editing) payload.category = null;
    }
    if (isAdmin) {
      if (!editing) {
        payload.priority = values.priority;
        if (values.assignee) payload.assignee = values.assignee;
      } else if (values.priority !== issue.priority) {
        payload.priority = values.priority;
      }
    } else if (!editing) {
      payload.priority = values.priority;
    }

    try {
      const saved = editing ? await issuesApi.update(id, payload) : await issuesApi.create(payload);
      notify(editing ? 'Issue updated.' : 'Issue created.');
      navigate(`/issues/${saved._id}`, { replace: true });
    } catch (error) {
      notify(apiErrorMessage(error), 'error');
    }
  }

  if (loading) return <LoadingPage label={editing ? 'Loading issue' : 'Preparing issue form'} />;
  if (loadError) return <ErrorState message={loadError} onRetry={() => navigate(editing ? `/issues/${id}` : '/issues')} />;
  const inactiveCurrentCategory = issue?.category && !issue.category.isActive;

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">{editing ? 'Issue details' : 'Issue tracking'}</span><h1>{editing ? 'Edit issue' : 'Create an issue'}</h1><p>{editing ? 'Update the report with the latest information.' : 'Describe the issue so the right people can understand and resolve it.'}</p></div>
      </div>
      <form className="panel form-panel form-grid" onSubmit={handleSubmit(submit)} noValidate>
        {inactiveCurrentCategory && <div className="form-notice form-span">This issue’s category is inactive. Its existing reference will be preserved unless you choose an active category.</div>}
        <Field id="title" className="form-span" label="Issue title" placeholder="Summarize the problem" maxLength={200} {...register('title')} error={errors.title?.message} />
        <TextAreaField id="description" className="form-span" label="Description" placeholder="Add context, observed behavior, and steps to reproduce…" {...register('description')} error={errors.description?.message} />
        <SelectField id="category" label="Category" {...register('category')} error={errors.category?.message}>
          <option value="">No category</option>
          {inactiveCurrentCategory && <option value={categoryId(issue.category)} disabled>{issue.category.name} (inactive)</option>}
          {categories.map((category) => <option value={categoryId(category)} key={category._id}>{category.name}</option>)}
        </SelectField>
        {(!editing || isAdmin) && (
          <SelectField id="priority" label="Priority" {...register('priority')} error={errors.priority?.message}>
            <option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option>
          </SelectField>
        )}
        {isAdmin && !editing && (
          <SelectField id="assignee" className="form-span" label="Assign to (optional)" {...register('assignee')} error={errors.assignee?.message}>
            <option value="">Leave unassigned</option>
            {users.map((target) => <option key={target.id} value={target.id}>{target.username} · {target.email}</option>)}
          </SelectField>
        )}
        <div className="form-actions form-span">
          <Link className="button button-secondary" to={editing ? `/issues/${id}` : '/issues'}>Cancel</Link>
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : editing ? 'Save changes' : 'Create issue'}</Button>
        </div>
      </form>
    </>
  );
}
