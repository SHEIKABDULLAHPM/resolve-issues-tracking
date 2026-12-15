import api, { clearCsrfToken } from './client.js';

let currentUserRequest;

export const authApi = {
  async currentUser() {
    if (!currentUserRequest) {
      currentUserRequest = api.get('/auth/me')
        .then(({ data }) => data.user)
        .finally(() => { currentUserRequest = null; });
    }
    return currentUserRequest;
  },
  async login(credentials) {
    const { data } = await api.post('/auth/login', credentials);
    clearCsrfToken();
    return data.user;
  },
  async demoLogin() {
    const { data } = await api.post('/auth/demo-login');
    clearCsrfToken();
    return data.user;
  },
  async register(details) {
    const { data } = await api.post('/auth/register', details);
    clearCsrfToken();
    return data.user;
  },
  async logout() {
    await api.post('/auth/logout');
    clearCsrfToken();
  },
};
