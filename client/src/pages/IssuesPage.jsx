import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminApi } from '../api/admin.js';
import { apiErrorMessage } from '../api/client.js';
import { issuesApi } from '../api/issues.js';
import { EmptyState, ErrorState, Pagination, PriorityBadge, Spinner, StatusBadge } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { categoryId, userId } from '../domain/issue.js';

const initialFilters = { search: '', status: '', priority: '', category: '', assignedTo: '', createdBy: '', sortBy: 'createdAt', sortOrder: 'desc' };

export default function IssuesPage({ adminView = false }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 0, total: 0 });
  const [categories, setCategories] = useState([]);
  const [users, setUsers] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const isAdmin = user?.role === 'ADMIN';
  const { status, priority, category, assignedTo, createdBy, sortBy, sortOrder } = filters;

  const query = useMemo(() => {
    const params = { page, limit: 10, sortBy, sortOrder };
    if (search.trim()) params.search = search.trim();
    if (status) params.status = status;
    if (priority) params.priority = priority;
    if (category) params.category = category;
    if (assignedTo) params.assignedTo = assignedTo;
    if (createdBy) params.createdBy = createdBy;
    if (adminView && archivedOnly) params.archived = true;
    return params;
  }, [page, status, priority, category, assignedTo, createdBy, sortBy, sortOrder, search, adminView, archivedOnly]);

  const load = useCallback(async (signal) => {
    try {
      const result = await issuesApi.list(query, { signal });
      setItems(result.items);
      setPagination(result.pagination);
    } catch (loadError) {
      if (loadError.name !== 'CanceledError' && loadError.code !== 'ERR_CANCELED') {
        setError(apiErrorMessage(loadError));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setSearch(filters.search), 250);
    return () => window.clearTimeout(timeout);
  }, [filters.search]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, refreshKey]);

  useEffect(() => {
    let active = true;
    const categoryRequest = isAdmin ? adminApi.categories() : adminApi.activeCategories();
    categoryRequest.then((result) => { if (active) setCategories(result); })
      .catch((loadError) => { if (active) notify(apiErrorMessage(loadError), 'error'); });
    if (isAdmin) {
      adminApi.users().then((result) => {
        if (active) {
          setAllUsers(result);
          setUsers(result.filter((item) => item.isActive !== false));
        }
      })
        .catch((loadError) => { if (active) notify(apiErrorMessage(loadError), 'error'); });
    }
    return () => { active = false; };
  }, [isAdmin, notify]);

  function updateFilter(key, value) {
    setError('');
    setLoading(true);
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }

  function changePage(nextPage) {
    setError('');
    setLoading(true);
    setPage(nextPage);
  }

  async function assign(issue, assignee) {
    try {
      const updated = await issuesApi.assign(issue._id, assignee || null);
      setItems((current) => current.map((item) => item._id === updated._id ? updated : item));
      notify(assignee ? 'Issue assignment updated.' : 'Issue is now unassigned.');
      setError('');
      setLoading(true);
      setRefreshKey((current) => current + 1);
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    }
  }

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">{adminView ? 'Administration' : 'Issue tracking'}</span><h1>{adminView ? 'All issues' : 'My issues'}</h1><p>{adminView ? 'Search, triage and assign issues across the workspace.' : 'Issues you reported or have been assigned to.'}</p></div>
        <div className="heading-actions"><Link className="button button-primary" to="/issues/new">＋ New issue</Link></div>
      </div>
      <section className="panel">
        <div className="filters">
          <div className="search-field">
            <Search size={15} aria-hidden="true" />
            <input aria-label="Search issues" placeholder="Search title or description" value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} />
          </div>
          <select aria-label="Filter by status" value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            <option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="RESOLVED">Resolved</option><option value="CLOSED">Closed</option>
          </select>
          <select aria-label="Filter by priority" value={filters.priority} onChange={(event) => updateFilter('priority', event.target.value)}>
            <option value="">All priorities</option>
            <option value="CRITICAL">Critical</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
          </select>
          <select aria-label="Filter by category" value={filters.category} onChange={(event) => updateFilter('category', event.target.value)}>
            <option value="">All categories</option>
            {categories.map((category) => <option value={categoryId(category)} key={category._id}>{category.name}</option>)}
          </select>
          {adminView && (
            <>
              <select aria-label="Filter by archive status" value={archivedOnly ? 'archived' : 'active'} onChange={(event) => {
                setError('');
                setLoading(true);
                setArchivedOnly(event.target.value === 'archived');
                setPage(1);
              }}>
                <option value="active">Active issues</option><option value="archived">Archived issues</option>
              </select>
              <select aria-label="Filter by assignee" value={filters.assignedTo} onChange={(event) => updateFilter('assignedTo', event.target.value)}>
                <option value="">All assignees</option>
                <option value="unassigned">Unassigned</option>
                {allUsers.map((target) => <option key={target.id} value={target.id}>{target.username}{target.isActive === false ? ' (inactive)' : ''}</option>)}
              </select>
              <select aria-label="Filter by creator" value={filters.createdBy} onChange={(event) => updateFilter('createdBy', event.target.value)}>
                <option value="">All creators</option>{allUsers.map((target) => <option key={target.id} value={target.id}>{target.username}</option>)}
              </select>
            </>
          )}
          <select aria-label="Sort issues" value={`${filters.sortBy}:${filters.sortOrder}`} onChange={(event) => {
            const [sortBy, sortOrder] = event.target.value.split(':');
            setError('');
            setLoading(true);
            setFilters((current) => ({ ...current, sortBy, sortOrder }));
            setPage(1);
          }}>
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="updatedAt:desc">Recently updated</option>
            <option value="priority:desc">Priority</option>
            <option value="title:asc">Title A–Z</option>
          </select>
        </div>
        {error ? <ErrorState message={error} onRetry={() => { setError(''); setLoading(true); load(); }} /> : loading ? <div className="panel-body"><Spinner label="Loading issues" /></div> : items.length ? (
          <div className="issue-table-wrap">
            <table className="issue-table">
              <thead><tr><th>Issue</th><th>Status</th><th>Priority</th><th>Category</th><th>{adminView ? 'Assignee' : 'Reported by'}</th><th>Updated</th></tr></thead>
              <tbody>
                {items.map((issue) => (
                  <tr key={issue._id}>
                    <td><Link to={`/issues/${issue._id}`} className="issue-title-link">{issue.title}</Link><span className="issue-description">{issue.description || 'No description'}</span></td>
                    <td><StatusBadge status={issue.status} /></td>
                    <td><PriorityBadge priority={issue.priority} /></td>
                    <td>{issue.category?.name || '—'}</td>
                    <td>
                      {adminView && archivedOnly ? issue.assignee?.username || 'Unassigned' : adminView ? (
                        <select
                          className="inline-select"
                          aria-label={`Assign ${issue.title}`}
                          value={userId(issue.assignee)}
                          onChange={(event) => assign(issue, event.target.value)}
                        >
                          <option value="">Unassigned</option>
                          {issue.assignee && !users.some((target) => target.id === userId(issue.assignee)) && <option value={userId(issue.assignee)} disabled>{issue.assignee.username} (inactive)</option>}
                          {users.map((target) => <option value={target.id} key={target.id}>{target.username}</option>)}
                        </select>
                      ) : issue.reporter?.username || '—'}
                    </td>
                    <td>{issue.updatedAt ? new Date(issue.updatedAt).toLocaleDateString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No issues match this view" description="Try changing your filters or create a new issue." action={<Link className="button button-secondary button-small" to="/issues/new">Create issue</Link>} />}
        <Pagination page={pagination.page || page} totalPages={pagination.totalPages || 0} onPageChange={changePage} />
      </section>
    </>
  );
}
