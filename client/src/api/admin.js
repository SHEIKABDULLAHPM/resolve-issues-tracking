import api from './client.js';

export const adminApi = {
  async users() {
    const { data } = await api.get('/admin/users');
    return data.data;
  },
  async setUserActive(id, isActive) {
    const { data } = await api.patch(`/admin/users/${id}/status`, { isActive });
    return data.user;
  },
  async categories() {
    const { data } = await api.get('/admin/categories');
    return data.data;
  },
  async activeCategories() {
    const { data } = await api.get('/categories');
    return data.data;
  },
  async createCategory(payload) {
    const { data } = await api.post('/categories', payload);
    return data.data;
  },
  async updateCategory(id, payload) {
    const { data } = await api.patch(`/categories/${id}`, payload);
    return data.data;
  },
  async setCategoryActive(id, isActive) {
    const { data } = await api.patch(`/categories/${id}/status`, { isActive });
    return data;
  },
};
