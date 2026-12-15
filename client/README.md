# ResolveIQ client

ResolveIQ's React single-page client. It uses Vite, Tailwind CSS 4, React
Router, Axios, React Hook Form, Zod, and Lucide icons.

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

Set `VITE_API_BASE_URL` to the backend API root for local development (the
example uses `http://localhost:3100/api`). Production builds use the same-origin
`/api` path, which `vercel.json` rewrites to the deployed API. The Vercel project
must use `client` as its root directory for this rewrite to apply. The CSRF
cookie/header names default to
`csrf_token` and `x-csrf-token`; if the backend overrides them, set matching
`VITE_CSRF_COOKIE_NAME` and `VITE_CSRF_HEADER_NAME` values.

## Verify and build

```sh
npm test
npm run lint
npm run build
npm run preview
```

The production build is written to `dist/`. Configure the web server to
rewrite client-side routes to `index.html`.

## Structure

- `src/api/` contains the shared Axios client and backend service modules.
- `src/context/` provides the cookie-backed authentication session and toasts.
- `src/components/` contains shared navigation, route guards, and UI controls.
- `src/pages/` contains user, issue, and ADMIN workflows.
- `src/domain/` contains issue permission/status helpers and focused tests.

Authentication uses the backend's HTTP-only session cookie; the JWT is never
stored in web storage. Mutating requests obtain the backend's signed CSRF token
from `GET /auth/csrf-token` and send it in the configured CSRF header. See
[`../server/docs/auth-frontend-integration.md`](../server/docs/auth-frontend-integration.md)
and [`../server/docs/issue-management.md`](../server/docs/issue-management.md)
for the API contract and authorization rules.

The login page's optional demo button signs in to the backend account configured
with `DEMO_USER_EMAIL`. Configure that variable only for a dedicated, active
`USER` account containing synthetic data.
