# API & Service Communication Contracts

ResolveIQ exposes 26 HTTP endpoints from one Express API, consumed by a React client through a centralized Axios service layer. Requests are synchronous JSON over HTTP; browser authentication uses cookies, and persistence is handled directly through Mongoose.

## Service Catalog

| Service | Port | Category | Purpose |
|---|---:|---|---|
| ResolveIQ client | 5173 (Vite development) | Client | React single-page UI; production is a static build. |
| ResolveIQ API | 3000 | API Layer | Authentication, authorization, issue and administration workflows. |
| MongoDB | Configured by deployment | Infrastructure | Persistent users, issues, categories, comments, activity, and audit records. |

## API Endpoints Inventory

All `/api` endpoints except `GET /api/auth/csrf-token` and `GET /api/health` require an authenticated cookie session. All state-changing methods require the CSRF cookie/header pair. ADMIN-only requirements are noted below.

| Service | Method | Path | Request and response | Frontend service / consumer |
|---|---|---|---|---|
| Auth | GET | `/api/auth/csrf-token` | No body; sets a readable signed CSRF cookie and returns `{success, csrfToken}`. | `api/client.js`; Axios mutation interceptor and `authApi` |
| Auth | POST | `/api/auth/register` | `{username,email,password}`; returns `{success,user}` and session/CSRF cookies (201). | `authApi.register`; `AuthContext`, `RegisterPage` |
| Auth | POST | `/api/auth/login` | `{email,password}`; returns `{success,user}` and session/CSRF cookies. | `authApi.login`; `AuthContext`, `LoginPage` |
| Auth | POST | `/api/auth/logout` | Auth cookie + CSRF header; returns success and clears cookies. | `authApi.logout`; `AuthContext`, `AppLayout` |
| Auth | GET | `/api/auth/me` | Auth cookie; returns the public current-user profile. | `authApi.currentUser`; `AuthContext`, protected routes |
| Issues | GET | `/api/issues` | Search/filter/sort/page query, including `assignedTo=unassigned`; returns issue array and pagination metadata. ADMIN may request `archived=true`. | `issuesApi.list`; `IssuesPage`, `AdminIssuesPage`, dashboards |
| Issues | POST | `/api/issues` | Issue fields; returns created issue (201). Assignment on create is ADMIN-only. | `issuesApi.create`; `IssueFormPage` |
| Issues | GET | `/api/issues/:id` | Issue ID; returns a populated issue or 404 when not visible. | `issuesApi.get`; `IssueDetailPage`, `IssueFormPage` |
| Issues | PATCH | `/api/issues/:id` | Editable issue fields; returns updated issue. Field permissions are enforced server-side. | `issuesApi.update`; `IssueFormPage` |
| Issues | PATCH | `/api/issues/:id/status` | `{status}`; returns updated issue after a valid transition. | `issuesApi.transition`; `IssueDetailPage` |
| Issues | PATCH | `/api/issues/:id/assign` | ADMIN `{assignee: userId|null}`; returns updated issue. | `issuesApi.assign`; `IssuesPage`, `IssueDetailPage` |
| Issues | PATCH | `/api/issues/:id/archive` | No body; soft-archives and returns the issue. | `issuesApi.archive`; `IssueDetailPage` |
| Issues | PATCH | `/api/issues/:id/restore` | ADMIN, no body; restores and returns the issue. | `issuesApi.restore`; `IssueDetailPage` |
| Issues | GET | `/api/issues/:id/activity` | `page`, `limit`; returns newest-first read-only activity plus pagination. The client fetches all pages and displays them chronologically. | `issuesApi.activity`; `IssueDetailPage` |
| Issues | DELETE | `/api/issues/:id` | Deprecated alias for soft archival; same authorization as archive. | No frontend caller |
| Categories | GET | `/api/categories` | Authenticated; returns active categories only. | `adminApi.activeCategories`; `IssuesPage`, `IssueFormPage` |
| Categories | POST | `/api/categories` | ADMIN `{name,description?}`; returns created category (201). | `adminApi.createCategory`; `AdminCategoriesPage` |
| Categories | PATCH | `/api/categories/:id` | ADMIN `{name?,description?}`; returns updated category. | `adminApi.updateCategory`; `AdminCategoriesPage` |
| Categories | PATCH | `/api/categories/:id/status` | ADMIN `{isActive}`; returns category and referencing-issue count. | `adminApi.setCategoryActive`; `AdminCategoriesPage` (deactivate/reactivate) |
| Categories | GET | `/api/admin/categories` | ADMIN; returns active and inactive categories. | `adminApi.categories`; `IssuesPage`, `AdminCategoriesPage`, `AdminDashboardPage` |
| Comments | GET | `/api/comments?issueId=:id` | Authenticated and issue-visible; returns chronologically ordered comments with populated authors. | `issuesApi.comments`; `IssueDetailPage` |
| Comments | POST | `/api/comments` | `{issue,content}`; returns created comment (201). | `issuesApi.addComment`; `IssueDetailPage` |
| Dashboard | GET | `/api/dashboard/stats` | Authenticated; returns visibility-scoped status totals excluding archived issues. | `dashboardApi.stats`; `DashboardPage`, `AdminDashboardPage` |
| Administration | GET | `/api/admin/users` | ADMIN; returns public user profiles, including activation state. | `adminApi.users`; `IssuesPage`, `IssueFormPage`, `IssueDetailPage`, `AdminUsersPage`, `AdminDashboardPage` |
| Administration | PATCH | `/api/admin/users/:id/status` | ADMIN `{isActive:boolean}`; returns updated public user profile. | `adminApi.setUserActive`; `AdminUsersPage` |
| Health | GET | `/api/health` | Public; returns API/runtime and Mongo connection state. | No frontend caller |

## Management & Observability Endpoints

| Service | Endpoint | Custom metrics |
|---|---|---|
| ResolveIQ API | `GET /api/health` | None identified; response includes process uptime and Mongo connection state. |

## DTOs & Contracts

The API uses Mongoose documents (`User`, `Issue`, `Category`, `Comment`, `Activity`, and `AuditLog`) as persistence and response models; there are no separate generated DTO classes or OpenAPI specification in the inspected source. The browser receives JSON profiles/documents and `{success:false,message,errors?}` error envelopes. Passwords are excluded from public profiles, and the JWT is never returned in a response body.

## Communication Patterns

- The React client calls the Express API with Axios `withCredentials: true`; service modules under `client/src/api/` own endpoint calls and response unwrapping.
- Login/register responses set the HTTP-only session cookie and a fresh readable CSRF cookie; the client clears its cached CSRF token and reads the rotated cookie for the next mutation. The `/auth/csrf-token` endpoint is used when the cookie is missing or after the exact invalid-token response.
- A shared in-flight promise prevents duplicate concurrent `/auth/me` calls during initial session restoration (including React StrictMode effect replay).
- The API calls controllers, services, and Mongoose synchronously. Issue/activity and category/audit writes use MongoDB transactions when the deployment is a replica set or sharded cluster; standalone MongoDB uses a documented sequential fallback without atomicity.
- No message broker, service discovery, API gateway, distributed retry, or circuit-breaker implementation was found. The Axios client retries once only when the response is the exact CSRF failure `403 Invalid CSRF token`.
- CORS allows credentials only for configured frontend origins. The API auth cookie is HTTP-only, `Secure` in production, and defaults to `SameSite=Lax`; the separately signed CSRF cookie is intentionally readable by JavaScript and echoed in the configured header. Invalid/missing CSRF tokens reject state-changing requests.
- Authentication is cookie JWT plus DB-backed user/role checks; ADMIN authorization is enforced in middleware/routes and issue services. HTTPS is deployment-dependent; production cookies require HTTPS. No TLS termination is configured in these source files.
- The current dashboard analytics beyond status totals are derived from real issue/user/category API data in the client; there is no dedicated aggregate analytics endpoint.

## Service Technology Matrix

| Service | Web | Data access | Discovery | Gateway | Health | Cache | Metrics |
|---|---|---|---|---|---|---|---|
| ResolveIQ client | React/Vite | None | None | None | None | None | None |
| ResolveIQ API | Express | Mongoose | None | None | `GET /api/health` | None identified | None identified |
| MongoDB | Database service | Native | Deployment-managed | None | Reported by API health route | N/A | N/A |

## Service Communication Sequence

<!-- mermaid-checked: every participant uses `participant Id as "Label"`, no \n in aliases/messages/notes, every alt/opt/loop closed by end, no `:` inside any alias -->
~~~mermaid
sequenceDiagram
    participant Browser as "React Client"
    participant Express as "Express API"
    participant OptionalAuth as "Optional Cookie Auth"
    participant CSRF as "CSRF Middleware"
    participant Route as "Issue Route and Validator"
    participant Auth as "Required Cookie Auth"
    participant Service as "Issue Service"
    participant Mongo as "MongoDB"

    Browser->>Express: PATCH /api/issues/{id}/status with cookies and CSRF header
    Express->>OptionalAuth: Resolve optional user context from cookie
    OptionalAuth->>Mongo: Load user when a valid cookie is present
    Mongo-->>OptionalAuth: User record or no matching user
    OptionalAuth-->>Express: Continue without rejecting
    Express->>CSRF: Validate origin and signed double-submit token
    alt Missing or invalid CSRF token
        CSRF-->>Express: Reject request
        Express-->>Browser: 403 JSON error envelope
    else CSRF token valid
        CSRF-->>Express: Continue request
        Express->>Route: Match route and validate status body
        Route->>Auth: Require authenticated cookie session
        Auth->>Mongo: Reload active user and DB-backed role
        Mongo-->>Auth: Active user profile and role
        alt Invalid session or unauthorized role
            Auth-->>Route: Reject authentication or role check
            Route-->>Express: 401 or 403 error
            Express-->>Browser: 401 or 403 JSON error envelope
        else Authenticated and authorized
            Auth-->>Route: Attach authenticated request user
            Route->>Service: transitionStatus(user, issueId, status)
            Service->>Mongo: Read issue and authorize transition
            Mongo-->>Service: Current issue
            Service->>Mongo: Save issue and append Activity in transaction when supported
            Mongo-->>Service: Updated issue and activity record
            Service-->>Route: Updated populated issue
            Route-->>Express: 200 JSON success envelope
            Express-->>Browser: 200 response
        end
    end
~~~
