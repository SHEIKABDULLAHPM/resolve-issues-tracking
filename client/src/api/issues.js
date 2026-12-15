import api from './client.js';

const unwrapData = ({ data }) => data.data;

export const issuesApi = {
  async list(params, config) {
    const { data } = await api.get('/issues', { params, ...config });
    return { items: data.data, pagination: data.pagination };
  },
  async listAll(params = {}) {
    const first = await this.list({ ...params, page: 1, limit: 50 });
    if (first.pagination.totalPages <= 1) return first.items;
    const remaining = await Promise.all(
      Array.from({ length: first.pagination.totalPages - 1 }, (_, index) =>
        this.list({ ...params, page: index + 2, limit: 50 }),
      ),
    );
    return first.items.concat(...remaining.map((page) => page.items));
  },
  async get(id) {
    return unwrapData(await api.get(`/issues/${id}`));
  },
  async create(payload) {
    return unwrapData(await api.post('/issues', payload));
  },
  async update(id, payload) {
    return unwrapData(await api.patch(`/issues/${id}`, payload));
  },
  async transition(id, status) {
    return unwrapData(await api.patch(`/issues/${id}/status`, { status }));
  },
  async assign(id, assignee) {
    return unwrapData(await api.patch(`/issues/${id}/assign`, { assignee }));
  },
  async archive(id) {
    return unwrapData(await api.patch(`/issues/${id}/archive`));
  },
  async restore(id) {
    return unwrapData(await api.patch(`/issues/${id}/restore`));
  },
  async activity(id) {
    const fetchPage = async (page) => {
      const { data } = await api.get(`/issues/${id}/activity`, { params: { page, limit: 50 } });
      return data;
    };
    const first = await fetchPage(1);
    const entries = [...first.data];
    const totalPages = first.pagination?.totalPages || 1;

    for (let page = 2; page <= totalPages; page += 5) {
      const lastPage = Math.min(page + 4, totalPages);
      const nextPages = await Promise.all(
        Array.from({ length: lastPage - page + 1 }, (_, index) => fetchPage(page + index)),
      );
      entries.push(...nextPages.flatMap((result) => result.data));
    }

    return entries;
  },
  async comments(id) {
    const { data } = await api.get('/comments', { params: { issueId: id } });
    return data.data;
  },
  async addComment(id, content) {
    return unwrapData(await api.post('/comments', { issue: id, content }));
  },
};
