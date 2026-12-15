# Frontend integration contract — cookie JWT auth (ResolveIQ)

The existing React client is under `client/` and uses the contracts below.
The API endpoint-to-service-to-page inventory is maintained in
[`api-service-contracts.md`](../../.github/modernize/assessment/engines/facts/api-service-contracts.md).

## What changed (breaking)

| Before | After |
| --- | --- |
| JWT returned in JSON body (`{ token, user }`) | **No token in any response body.** JWT is only in an `HttpOnly` cookie (`access_token`). JavaScript must never see it. |
| `Authorization: Bearer <token>` header | **Removed.** Auth middleware reads only the cookie. Sending the header has no effect. |
| Token in `localStorage` / `sessionStorage` | **Forbidden — delete all such code.** Any stored token is dead; keeping it creates a false sense of session. |
| Public issue/comment/dashboard/admin APIs | **All require login.** Admin requires `ADMIN` role. Only `GET /api/health` is public. |
| Any-origin CORS with credentials | **Explicit allowlist** (`CLIENT_ORIGIN` on the server). Your dev origin must be listed server-side. |

## Cookies the browser now handles

- `access_token` — JWT, `HttpOnly; Path=/; SameSite=Lax` (dev/same-site) or
  `SameSite=None; Secure` (cross-site production over HTTPS). JS cannot read it.
- `csrf_token` — signed double-submit token, **readable by JS on purpose**
  (`token.hmac`). You echo its full value in the `x-csrf-token` header.

## Required client behaviour

### 1. Send credentials on every API call

```js
// fetch
await fetch(url, { credentials: 'include', headers, ...init });

// axios (once, globally)
axios.defaults.withCredentials = true;
```

Without this the browser drops the cookies and every protected route 401s.

### 2. Obtain a CSRF token before the first mutating call

```http
GET /api/auth/csrf-token   →  Set-Cookie: csrf_token=<token.hmac>; …
                              { "success": true, "csrfToken": "<token.hmac>" }
```

The client reads the signed CSRF cookie for mutations and fetches this endpoint
only when no cookie is available or after the exact `403 Invalid CSRF token`
response. Login and registration set a fresh CSRF cookie; the client clears
its in-memory token cache so the next mutation reads the new value. Attach it
to **every** POST/PUT/PATCH/DELETE:

```js
const csrf = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]*)/)?.[1];
await fetch('/api/issues', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json', 'x-csrf-token': decodeURIComponent(csrf ?? '') },
  body: JSON.stringify({ title: '...' }),
});
```

With axios, add an interceptor that reads the cookie and sets
`x-csrf-token` on mutating methods only. GET/HEAD/OPTIONS need no token.

### 3. Login / register / logout / session restore

```http
POST /api/auth/register { username, email, password }
  → 201 { success:true, user:{id,username,email,role} } + Set-Cookie(access_token, csrf_token rotated)
  → 400 validation (errors:[{field,message}]) | 403 CSRF | 409 duplicate | 429 rate-limited

POST /api/auth/login { email, password }
  → 200 { success:true, user } + cookies | 401 "Invalid credentials" (same for unknown email & wrong password)

POST /api/auth/logout            (auth cookie + CSRF header required)
  → 200 { success:true } + clears both cookies

GET  /api/auth/me                (auth cookie required)
  → 200 { success:true, user } | 401
```

Session restore on page load = `GET /api/auth/me`. If 401, the user is logged
out — there is no token to rehydrate from storage. Never store the user
object as an auth signal beyond what `/me` just returned.

### 4. Error handling

All API errors share `{ success:false, message, errors?:[{field,message}] }`:

- `400` validation / malformed JSON / bad id
- `401` not logged in, expired/invalid session, bad credentials
- `403` CSRF failure (`Invalid CSRF token` — re-fetch `/csrf-token` and retry once) or insufficient role
- `404` unknown route / missing issue
- `409` duplicate email/username (register)
- `429` too many login/register attempts (wait, then retry)

## Deployment notes for the frontend

- **Same-origin** (frontend served by the API or a same-site proxy):
  server `COOKIE_SAMESITE=lax` (default), `CLIENT_ORIGIN` may stay empty in
  production. Nothing else changes.
- **Cross-origin** (e.g. `app.example.com` → `api.example.com`):
  server needs `CLIENT_ORIGIN=https://app.example.com`,
  `COOKIE_SAMESITE=none` + `NODE_ENV=production` (HTTPS mandatory), and
  optionally `COOKIE_DOMAIN=.example.com`. The frontend still uses
  `credentials:'include'` + the CSRF header exactly as above.
- Local dev defaults accept `localhost:5173` and `localhost:3000` origins.

## Public demo login

Set `DEMO_USER_EMAIL` on the backend to enable the login page's demo button. It
must identify an existing, active `USER` account. The endpoint does not create
accounts or accept a password; anyone can sign in as that account, so use a
dedicated account with synthetic, non-sensitive data. Requests remain CSRF
protected and share the login rate limit. If the variable is unset or points to
an unavailable, inactive, or admin account, demo login is disabled.

## Client integration status

- Axios sends cookies with `withCredentials`; it does not persist JWTs or build
  bearer authorization headers.
- Session state is restored through `/api/auth/me`; concurrent current-user
  requests share one in-flight request, and only 401 responses expire a session.
- CSRF headers use the readable signed cookie; the client refreshes and retries
  once only for the exact invalid-CSRF response.
- Login, registration, logout, protected routes, and role-based navigation are
  implemented in `client/src/`. Browser workflows against a live deployment
  must still be verified in that deployment environment.
