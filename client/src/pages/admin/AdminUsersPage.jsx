import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, ShieldCheck, UserRound, Users } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button, EmptyState, ErrorState, LoadingPage, Pagination } from '../../components/ui.jsx';
import { ConfirmDialog } from '../../components/Modal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { initials } from '../../domain/issue.js';

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const { notify } = useToast();
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await adminApi.users());
    } catch (loadError) {
      setError(apiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => users.filter((item) => {
    const matchesText = `${item.username} ${item.email}`.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = activeFilter === 'all' || (activeFilter === 'active' ? item.isActive !== false : item.isActive === false);
    return matchesText && matchesStatus;
  }), [users, search, activeFilter]);
  const pageSize = 10;
  const pageCount = Math.ceil(filtered.length / pageSize);
  const visibleUsers = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function toggleStatus() {
    if (!target) return;
    setBusy(true);
    try {
      const updated = await adminApi.setUserActive(target.id, !target.isActive);
      setUsers((current) => current.map((item) => item.id === updated.id ? updated : item));
      setPage(1);
      notify(`${updated.username} is now ${updated.isActive ? 'active' : 'inactive'}.`);
      setTarget(null);
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingPage label="Loading users" />;
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setLoading(true); load(); }} />;

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">Administration</span><h1>User management</h1><p>Review registered accounts and manage access. Roles are read-only here.</p></div>
        <span className="metric-chip"><Users size={15} /> {users.length} accounts</span>
      </div>
      <section className="panel">
        <div className="filters">
          <div className="search-field table-search"><Search size={15} /><input aria-label="Search users" placeholder="Search username or email" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></div>
          <select aria-label="Filter users by activation" value={activeFilter} onChange={(event) => { setActiveFilter(event.target.value); setPage(1); }}>
            <option value="all">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
        </div>
        {filtered.length ? (
          <div className="issue-table-wrap"><table className="issue-table">
            <thead><tr><th>User</th><th>Role</th><th>Joined</th><th>Status</th><th aria-label="Actions" /></tr></thead>
            <tbody>{visibleUsers.map((item) => (
              <tr key={item.id}>
                <td><div className="person"><span className="avatar">{initials(item)}</span><span className="person-name"><strong>{item.username}</strong><small>{item.email}</small></span></div></td>
                <td><span className="metric-chip">{item.role === 'ADMIN' ? <ShieldCheck size={13} /> : <UserRound size={13} />}{item.role}</span></td>
                <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</td>
                <td><span className={`badge ${item.isActive === false ? 'badge-high' : 'badge-resolved'}`}>{item.isActive === false ? 'INACTIVE' : 'ACTIVE'}</span></td>
                <td><div className="user-table-actions"><Button size="small" variant="secondary" disabled={item.id === currentUser?.id} onClick={() => setTarget(item)}>{item.isActive === false ? 'Activate' : 'Deactivate'}</Button></div></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No users found" description="Try another search or account status." />}
        <Pagination label="User pages" page={page} totalPages={pageCount} onPageChange={setPage} />
      </section>
      {target && (
        <ConfirmDialog
          title={target.isActive ? 'Deactivate this account?' : 'Activate this account?'}
          message={target.isActive ? `${target.username} will no longer be able to sign in or receive new issue assignments. Existing records are preserved.` : `${target.username} will be able to sign in and receive issue assignments again.`}
          confirmLabel={target.isActive ? 'Deactivate user' : 'Activate user'}
          destructive={target.isActive}
          busy={busy}
          onClose={() => setTarget(null)}
          onConfirm={toggleStatus}
        />
      )}
    </>
  );
}
