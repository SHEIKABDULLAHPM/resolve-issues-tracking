import api from './client.js';

export const dashboardApi = {
  async stats() {
    const { data } = await api.get('/dashboard/stats');
    return data.data;
  },
};
