import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CircleAlert, CircleCheck, Clock3, Layers3, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dashboardApi } from '../api/dashboard.js';
import { issuesApi } from '../api/issues.js';
import { apiErrorMessage } from '../api/client.js';
import { EmptyState, ErrorState, LoadingPage, PriorityBadge, StatusBadge } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const statusNames = [
  ['OPEN', 'Open'],
  ['IN_PROGRESS', 'In progress'],
  ['RESOLVED', 'Resolved'],
  ['CLOSED', 'Closed'],
];
const priorityNames = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
function Distribution({ title, items, total, renderLabel }) {
  return (
    <section className="panel">
      <header className="panel-header"><div><h2>{title}</h2><p>Current issue distribution</p></div></header>
      <div className="panel-body bar-list">
        {items.map(([key, count, color]) => (
          <div className="bar-row" key={key}>
            <span>{renderLabel(key)}</span>
            <div className="bar-track" aria-label={`${key}: ${count}`}><div className="bar-fill" style={{ width: `${total ? Math.max((count / total) * 100, count ? 3 : 0) : 0}%`, background: color }} /></div>
            <span className="bar-count">{count}</span>
          </div>
        ))}
        {!items.length && <p className="table-empty">No issue data yet.</p>}
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [issues, setIssues] = useState([]);
  const [priorityCounts, setPriorityCounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextStats, recent] = await Promise.all([
        dashboardApi.stats(),
        issuesApi.list({ sortBy: 'updatedAt', sortOrder: 'desc', limit: 5, page: 1 }),
      ]);
      const allIssues = await issuesApi.listAll();
      setStats(nextStats);
      setIssues(recent.items);
      setPriorityCounts(priorityNames.map((name) => [name, allIssues.filter((issue) => issue.priority === name).length]));
    } catch (loadError) {
      setError(apiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <LoadingPage label="Loading your dashboard" />;
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setLoading(true); load(); }} />;

  const cards = [
    { label: 'Total issues', value: stats?.total ?? 0, icon: Layers3, note: 'Visible in your workspace' },
    { label: 'Open', value: stats?.OPEN ?? stats?.open ?? 0, icon: CircleAlert, note: 'Awaiting action' },
    { label: 'In progress', value: stats?.IN_PROGRESS ?? 0, icon: Clock3, note: 'Being worked on' },
    { label: 'Resolved', value: stats?.RESOLVED ?? stats?.resolved ?? 0, icon: CircleCheck, note: 'Successfully resolved' },
  ];
  const statusItems = statusNames.map(([key]) => [key, stats?.[key] ?? (key === 'OPEN' ? stats?.open : key === 'RESOLVED' ? stats?.resolved : 0), '#617de9']);

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">Your workspace</span><h1>Good to see you, {user?.username}</h1><p>Here’s the latest view of issues you reported or have been assigned.</p></div>
        <div className="heading-actions"><Link className="button button-primary" to="/issues/new"><Plus size={16} /> Create issue</Link></div>
      </div>
      <div className="stats-grid">
        {cards.map(({ label, value, icon: Icon, note }) => (
          <article className="stat-card" key={label}>
            <div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={16} /></span></div>
            <strong className="stat-value">{value}</strong><span className="stat-note">{note}</span>
          </article>
        ))}
      </div>
      <div className="content-grid">
        <section className="panel">
          <header className="panel-header"><div><h2>Recently updated</h2><p>Your latest issue activity</p></div><Link className="panel-link" to="/issues">All issues <ArrowRight size={14} /></Link></header>
          {issues.length ? (
            <div className="issue-table-wrap"><table className="issue-table">
              <thead><tr><th>Issue</th><th>Status</th><th>Priority</th><th>Updated</th></tr></thead>
              <tbody>{issues.map((issue) => (
                <tr key={issue._id}>
                  <td><Link to={`/issues/${issue._id}`} className="issue-title-link">{issue.title}</Link><span className="issue-description">{issue.description || 'No description'}</span></td>
                  <td><StatusBadge status={issue.status} /></td>
                  <td><PriorityBadge priority={issue.priority} /></td>
                  <td>{new Date(issue.updatedAt).toLocaleDateString()}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <EmptyState title="No issues yet" description="Create an issue to start tracking work." action={<Link className="button button-secondary button-small" to="/issues/new">Create issue</Link>} />}
        </section>
        <div className="surface-stack">
          <Distribution title="Status overview" items={statusItems} total={stats?.total || 0} renderLabel={(key) => key.replace('_', ' ')} />
          <Distribution title="Priority overview" items={priorityCounts.map(([key, count]) => [key, count, key === 'CRITICAL' ? '#d94d4d' : key === 'HIGH' ? '#e28b50' : key === 'MEDIUM' ? '#d5a840' : '#8290a4'])} total={stats?.total || 0} renderLabel={(key) => <PriorityBadge priority={key} />} />
        </div>
      </div>
    </>
  );
}
