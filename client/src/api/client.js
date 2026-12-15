import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.PROD
    ? '/api'
    : import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

const csrfCookieName = import.meta.env.VITE_CSRF_COOKIE_NAME || 'csrf_token';
const csrfHeaderName = import.meta.env.VITE_CSRF_HEADER_NAME || 'x-csrf-token';
const safeMethods = new Set(['get', 'head', 'options']);
let csrfToken = null;
let csrfRequest = null;

function readCsrfCookie() {
  if (typeof document === 'undefined') return null;
  const cookie = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${csrfCookieName}=`));
  if (!cookie) return null;
  return decodeURIComponent(cookie.slice(csrfCookieName.length + 1));
}

export async function refreshCsrfToken() {
  csrfToken = null;
  if (!csrfRequest) {
    csrfRequest = api.get('/auth/csrf-token')
      .then(({ data }) => {
        csrfToken = data.csrfToken || readCsrfCookie();
        if (!csrfToken) throw new Error('The server did not provide a CSRF token.');
        return csrfToken;
      })
      .finally(() => { csrfRequest = null; });
  }
  return csrfRequest;
}

async function ensureCsrfToken() {
  const cookieToken = readCsrfCookie();
  if (cookieToken) {
    csrfToken = cookieToken;
    return cookieToken;
  }
  return csrfToken || refreshCsrfToken();
}

api.interceptors.request.use(async (config) => {
  if (!safeMethods.has((config.method || 'get').toLowerCase())) {
    config.headers.set(csrfHeaderName, await ensureCsrfToken());
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    const response = error.response;
    if (
      config &&
      response?.status === 403 &&
      response.data?.message === 'Invalid CSRF token' &&
      !config._csrfRetried
    ) {
      config._csrfRetried = true;
      try {
        config.headers.set(csrfHeaderName, await refreshCsrfToken());
        return api(config);
      } catch {
        return Promise.reject(error);
      }
    }

    if (
      response?.status === 401 &&
      !['/auth/login', '/auth/register', '/auth/me'].some((path) => config?.url?.includes(path))
    ) {
      window.dispatchEvent(new CustomEvent('resolveiq:session-expired'));
    }
    return Promise.reject(error);
  },
);

export function clearCsrfToken() {
  csrfToken = null;
}

export function apiErrorMessage(error) {
  const payload = error?.response?.data;
  if (Array.isArray(payload?.errors) && payload.errors.length) {
    return payload.errors.map((item) => item.message).join('. ');
  }
  return payload?.message || error?.message || 'Something went wrong. Please try again.';
}

export default api;
