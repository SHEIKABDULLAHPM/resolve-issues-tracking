import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Archive, FolderKanban, Pencil, Plus, Search } from 'lucide-react';
import { z } from 'zod';
import { adminApi } from '../../api/admin.js';
import { apiErrorMessage } from '../../api/client.js';
import { Button, EmptyState, ErrorState, Field, LoadingPage, Pagination, TextAreaField } from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';
import { useToast } from '../../context/ToastContext.jsx';

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(80, 'Use 80 characters or fewer'),
  description: z.string().max(500, 'Description is limited to 500 characters'),
});

function CategoryForm({ category, onClose, onSaved }) {
  const { notify } = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: category?.name || '', description: category?.description || '' },
  });

  async function submit(values) {
    try {
      if (category) await adminApi.updateCategory(category._id, values);
      else await adminApi.createCategory(values);
      notify(category ? 'Category updated.' : 'Category created.');
      await onSaved();
      onClose();
    } catch (error) {
      notify(apiErrorMessage(error), 'error');
    }
  }

  return (
    <Modal title={category ? 'Edit category' : 'Create category'} onClose={onClose}>
      <form className="modal-body form-grid" onSubmit={handleSubmit(submit)} noValidate>
        <Field id="category-name" className="form-span" label="Name" placeholder="e.g. Infrastructure" maxLength={80} {...register('name')} error={errors.name?.message} />
        <TextAreaField id="category-description" className="form-span" label="Description" placeholder="What kind of issues belong here?" maxLength={500} {...register('description')} error={errors.description?.message} />
        <footer className="form-actions form-span">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : category ? 'Save changes' : 'Create category'}</Button>
        </footer>
      </form>
    </Modal>
  );
}

export default function AdminCategoriesPage() {
  const { notify } = useToast();
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(undefined);
  const [deactivating, setDeactivating] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCategories(await adminApi.categories());
    } catch (loadError) {
      setError(apiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const filtered = useMemo(() => categories.filter((category) => {
    const matchesText = `${category.name} ${category.description || ''}`.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = activeFilter === 'all' || (activeFilter === 'active' ? category.isActive : !category.isActive);
    return matchesText && matchesStatus;
  }), [categories, search, activeFilter]);
  const pageSize = 10;
  const pageCount = Math.ceil(filtered.length / pageSize);
  const visibleCategories = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function setActive(category, isActive) {
    setBusy(true);
    try {
      const result = await adminApi.setCategoryActive(category._id, isActive);
      notify(isActive
        ? `${category.name} is active again.`
        : `Category deactivated. ${result.referencingIssues} existing issue(s) keep this category reference.`);
      setPage(1);
      await load();
      setDeactivating(null);
    } catch (requestError) {
      notify(apiErrorMessage(requestError), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingPage label="Loading categories" />;
  if (error) return <ErrorState message={error} onRetry={() => { setError(''); setLoading(true); load(); }} />;

  return (
    <>
      <div className="page-heading">
        <div><span className="eyebrow">Administration</span><h1>Categories</h1><p>Organize issue reports without breaking existing category references.</p></div>
        <Button onClick={() => setEditing(null)}><Plus size={15} /> New category</Button>
      </div>
      <section className="panel">
        <div className="filters">
          <div className="search-field table-search"><Search size={15} /><input aria-label="Search categories" placeholder="Search categories" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></div>
          <select aria-label="Filter categories by activation" value={activeFilter} onChange={(event) => { setActiveFilter(event.target.value); setPage(1); }}>
            <option value="all">All categories</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
        </div>
        {filtered.length ? (
          <div className="issue-table-wrap"><table className="issue-table">
            <thead><tr><th>Category</th><th>Description</th><th>Status</th><th>Updated</th><th aria-label="Actions" /></tr></thead>
            <tbody>{visibleCategories.map((category) => (
              <tr key={category._id}>
                <td><span className="category-name"><FolderKanban size={14} style={{ verticalAlign: '-3px', marginRight: 7 }} />{category.name}</span></td>
                <td>{category.description || '—'}</td>
                <td><span className={`badge ${category.isActive ? 'badge-resolved' : 'badge-high'}`}>{category.isActive ? 'ACTIVE' : 'INACTIVE'}</span></td>
                <td>{category.updatedAt ? new Date(category.updatedAt).toLocaleDateString() : '—'}</td>
                <td><div className="user-table-actions">
                  <Button size="small" variant="secondary" onClick={() => setEditing(category)}><Pencil size={13} /> Edit</Button>
                  {category.isActive && <Button size="small" variant="ghost" aria-label={`Deactivate ${category.name}`} onClick={() => setDeactivating(category)}><Archive size={14} /></Button>}
                  {!category.isActive && <Button size="small" variant="secondary" onClick={() => setActive(category, true)}>Activate</Button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <EmptyState title="No categories found" description="Create a category or adjust your search." />}
        <Pagination label="Category pages" page={page} totalPages={pageCount} onPageChange={setPage} />
      </section>
      {editing !== undefined && <CategoryForm category={editing || null} onClose={() => setEditing(undefined)} onSaved={load} />}
      {deactivating && (
        <ConfirmDialog
          title="Deactivate category?"
          message={`New issues can no longer use “${deactivating.name}”. Existing issues retain their reference.`}
          confirmLabel="Deactivate category"
          destructive
          busy={busy}
          onClose={() => setDeactivating(null)}
          onConfirm={() => setActive(deactivating, false)}
        />
      )}
    </>
  );
}
