import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CircleAlert, CircleCheck, Layers3, UserRound, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminApi } from '../../api/admin.js';
import { apiErrorMessage } from '../../api/client.js';
import { dashboardApi } from '../../api/dashboard.js';
import { issuesApi } from '../../api/issues.js';
import { EmptyState, ErrorState, LoadingPage, PriorityBadge, StatusBadge } from '../../components/ui.jsx';

const priorityOrder = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const priorityColors = { CRITICAL: '#d94d4d', HIGH: '#e28b50', MEDIUM: '#d5a840', LOW: '#8290a4' };

function Distribution({ title, rows, colorFor = () => '#617de9' }) {
  const maximum = Math.max(1, ...rows.map(([, count]) => count));
  return (
    <section className="panel">
      <header className="panel-header"><div><h2>{title}</h2><p>Active issues only</p></div></header>
      <div className="panel-body bar-list">
        {rows.length ? rows.map(([label, count]) => (
          <div className="bar-row" key={label}>
            <span>{label}</span>
            <div className="bar-track" aria-label={`${label}: ${count}`}><div className="bar-fill" style={{ width: `${count ? Math.max((count / maximum) * 100, 3) : 0}%`, background: colorFor(label) }} /></div>
            <span className="bar-count">{count}</span>
          </div>
        )) : <p className="table-empty">No data to display.</p>}
      </div>
    </section>
  );
}

export default function AdminDashboardPage() {
  const [stats, setStats] = useState(null);
  const [issues, setIssues] = useState([]);
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextStats, allIssues, allUsers, allCategories] = await Promise.all([
        dashboardApi.stats(),
        issuesApi.listAll({ sortBy: 'createdAt', sortOrder: 'desc' }),
        adminApi.users(),
        adminApi.categories(),
      ]);
      setStats(nextStats);
      setIssues(allIssues);
      setUsers(allUsers);
      setCategories(allCategories);
    } catch (loadError) {
      setError(apiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const priorityRows = useMemo(() => priorityOrder.map((priority) => [
    priority,
    issues.filter((issue) => issue.priority === priority).length,
  ]), [issues]);
  const categoryRows = useMemo(() => categories
    .map((category) => [`${category.name}${category.isActive ? '' : ' (inactive)'}`, issues.filter((issue) => String(issue.category?._id || issue.category || '') === String(category._id)).length])
    .sort((a, b) => b[1] - a[1]), [categories, issues]);
  const workload = useMemo(() => users.filter((target) => target.isActive)
    .map((target) => [target.username, issues.filter((issue) => String(issue.assignee?._id || issue.assignee || '') === String(target.id)).length])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7), [users, issues]);

  if (loading) return <LoadingPage label="Loading administration overview" />;
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setLoading(true); load(); }} />;

  const cards = [
    { label: 'Total issues', value: stats?.total ?? 0, icon: Layers3 },
    { label: 'Open', value: stats?.OPEN ?? stats?.open ?? 0, icon: CircleAlert },
    { label: 'In progress', value: stats?.IN_PROGRESS ?? 0, icon: Activity },
    { label: 'Resolved', value: stats?.RESOLVED ?? stats?.resolved ?? 0, icon: CircleCheck },
    { label: 'Closed', value: stats?.CLOSED ?? 0, icon: CheckIcon },
    { label: 'Unassigned', value: issues.filter((issue) => !issue.assignee).length, icon: UserRound },
  ];

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">Administration</span><h1>Workspace overview</h1><p>Operational health across issues, priorities, categories and team workload.</p></div>
        <Link className="button button-primary" to="/admin/issues">Manage issues</Link>
      </div>
      <div className="stats-grid">
        {cards.map(({ label, value, icon: Icon }) => (
          <article className="stat-card" key={label}>
            <div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={16} /></span></div>
            <strong className="stat-value">{value}</strong>
          </article>
        ))}
      </div>
      <div className="admin-grid">
        <section className="panel">
          <header className="panel-header"><div><h2>Recently reported</h2><p>Newest issues in the workspace</p></div><Link className="panel-link" to="/admin/issues">All issues →</Link></header>
          {issues.slice(0, 5).length ? (
            <div className="issue-table-wrap"><table className="issue-table">
              <thead><tr><th>Issue</th><th>Creator</th><th>Status</th><th>Priority</th><th>Reported</th></tr></thead>
              <tbody>{issues.slice(0, 5).map((issue) => (
                <tr key={issue._id}>
                  <td><Link to={`/issues/${issue._id}`} className="issue-title-link">{issue.title}</Link><span className="issue-description">{issue.description || 'No description'}</span></td>
                  <td>{issue.reporter?.username || '—'}</td>
                  <td><StatusBadge status={issue.status} /></td>
                  <td><PriorityBadge priority={issue.priority} /></td>
                  <td>{new Date(issue.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <EmptyState title="No issues reported" description="New issues will appear here." />}
        </section>
        <Distribution title="Priority distribution" rows={priorityRows} colorFor={(priority) => priorityColors[priority]} />
        <Distribution title="Category distribution" rows={categoryRows} />
        <Distribution title="Team workload" rows={workload} />
        <section className="panel">
          <header className="panel-header"><div><h2>Workspace counts</h2><p>Registered accounts and categories</p></div></header>
          <div className="panel-body">
            <div className="metric-strip">
              <span className="metric-chip"><Users size={14} /> Users <strong>{users.length}</strong></span>
              <span className="metric-chip"><Layers3 size={14} /> Active categories <strong>{categories.filter((category) => category.isActive).length}</strong></span>
            </div>
            <Link to="/admin/users" className="panel-link">Manage users →</Link>
            <span className="sr-only">Open issues: {stats?.OPEN ?? stats?.open ?? 0}</span>
          </div>
        </section>
      </div>
    </>
  );
}

function CheckIcon(props) {
  return <CircleCheck {...props} />;
}
