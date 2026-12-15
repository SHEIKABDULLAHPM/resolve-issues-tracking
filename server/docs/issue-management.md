# Issue Management Engine — API documentation (Phase 4)

All issue and category endpoints require the Phase-3 cookie session
(`HttpOnly` JWT cookie). Mutations also require the signed CSRF header
(`x-csrf-token`). Responses use
`{ success, data[, pagination] }` / `{ success:false, message, errors? }`.
Errors flow through the centralized handler: 400 validation/cast, 401
unauthenticated/inactive, 403 forbidden field/permission, 404 not found
(including "exists but not visible to you" — no existence oracle), 409
duplicate/conflict, 429 rate-limited.
The authentication and CSRF errors apply to every protected endpoint below;
all mutations require both the session cookie and a valid CSRF header.

## Domain values

- Status: `OPEN | IN_PROGRESS | RESOLVED | CLOSED`
- Priority: `LOW | MEDIUM | HIGH | CRITICAL`
- Input is case-insensitive and legacy `in-progress` is accepted; stored and
  returned values are always canonical uppercase.

## Status transitions

```
OPEN → IN_PROGRESS → RESOLVED → CLOSED
                      ↓            ↑
                      └→ IN_PROGRESS (reopen work)
CLOSED → OPEN   (ADMIN only)
```

Every other pair is rejected with 400. Entering `RESOLVED` sets `resolvedAt`
(leaving `RESOLVED→IN_PROGRESS` clears it); entering `CLOSED` sets
`closedAt` (reopening clears both). Each transition writes a
`STATUS_CHANGED` activity record with from/to.

## Permission matrix

| Action | USER creator (own OPEN, unassigned) | USER assignee | USER other | ADMIN |
| --- | --- | --- | --- | --- |
| View (get/list) | own | assigned | 404 | all |
| Edit title/description/category | ✅ | ❌ (403) | 404 | ✅ all fields |
| Edit priority | ❌ 403 | ❌ | 404 | ✅ |
| Change status | ❌ (assignee/admin only) | ✅ valid transitions | 404 | ✅ valid transitions |
| Assign / reassign | ❌ | ❌ | ❌ | ✅ (active users only) |
| Archive | ✅ own OPEN unassigned | ❌ | ❌ | ✅ any |
| Restore archived | ❌ | ❌ | ❌ | ✅ (409 if category inactive) |
| View activity | ✅ own | ✅ assigned | 404 | ✅ all |

Archived issues are invisible to USERs everywhere (list excludes,
get/activity 404). Sending forbidden fields (e.g. a creator sending
`priority`, or anyone sending `reporter`/`resolvedAt`/timestamps) is
**rejected with 403** — never silently applied (mass-assignment protection).
`reporter` is always forced server-side to the authenticated user.

## Issues

Authentication is the HTTP-only JWT cookie for every endpoint below. Every
state-changing request also needs `x-csrf-token`. Success bodies are
`{success:true,data}`; list endpoints also return `pagination`. Errors use
`{success:false,message,errors?}`.

| Method & endpoint | Authorization | Request parameters/body | Success | Possible errors |
| --- | --- | --- | --- | --- |
| `GET /api/issues` | Authenticated; results visibility-scoped | Query: `status, priority, category, assignedTo, createdBy, search, sortBy, sortOrder, page, limit`; ADMIN may use `archived=true` | 200 `{success:true,data:[...],pagination:{page,limit,total,totalPages}}` | 400 invalid query; 403 USER filtering by `createdBy` |
| `POST /api/issues` | Authenticated; ADMIN required if `assignee` is supplied | JSON: `{title*, description?, priority?, category?, assignee?}` | 201 `{success:true,data:issue}`; status and reporter are server-set | 400 invalid data/assignee; 403 USER assignment attempt; 404 missing category |
| `GET /api/issues/:id` | Authenticated and issue-visible (reporter, assignee, or ADMIN) | Path: issue `id` | 200 `{success:true,data:issue}` | 400 invalid id; 404 missing or not visible |
| `PATCH /api/issues/:id` | Authenticated; ADMIN or eligible creator of own OPEN/unassigned issue | JSON: `{title?, description?, category?, priority?(ADMIN), status?(ADMIN)}` | 200 `{success:true,data:issue}` | 400 invalid data/transition; 403 forbidden field/permission; 404 missing or not visible |
| `PATCH /api/issues/:id/status` | Authenticated; assigned user or ADMIN | JSON: `{status*}` | 200 `{success:true,data:issue}` | 400 invalid transition/status; 403 role/assignment restriction; 404 missing or not visible |
| `PATCH /api/issues/:id/assign` | Authenticated ADMIN | JSON: `{assignee: ObjectId|null}` | 200 `{success:true,data:issue}` | 400 invalid/inactive target; 403 non-admin; 404 issue not found |
| `PATCH /api/issues/:id/archive` | Authenticated ADMIN or creator of own OPEN/unassigned issue | Path: issue `id`; no body | 200 `{success:true,data:archivedIssue}` | 400 already archived; 403 permission; 404 missing or not visible |
| `PATCH /api/issues/:id/restore` | Authenticated ADMIN | Path: issue `id`; no body | 200 `{success:true,data:restoredIssue}` | 400 not archived; 403 non-admin; 404 missing; 409 inactive category |
| `GET /api/issues/:id/activity` | Authenticated and issue-visible | Path: issue `id`; query `page, limit` | 200 `{success:true,data:[...],pagination}` newest-first | 400 invalid id/query; 404 missing or not visible |
| `DELETE /api/issues/:id` | Same as archive | Path: issue `id`; no body | 200 `{success:true,data:archivedIssue}` | Same as archive; deprecated alias, never hard-deletes |

`assignee` on issue creation is an ADMIN-only convenience; regular users must
create an unassigned issue and an ADMIN assigns it through the dedicated
endpoint. `PATCH /api/issues/:id` never changes assignment: attempts using
`assignee` or `assignedTo` are rejected.

### Query parameters (`GET /api/issues`)

- `search` — case-insensitive substring over title+description (regex-escaped).
- `status`, `priority` — canonical enums (case-insensitive input).
- `category` — ObjectId; `assignedTo` — ObjectId or the literal `unassigned`
  (legacy alias `assignee` accepts ObjectIds).
- `createdBy` (legacy alias `creator`) — ObjectId, **ADMIN only** (USER → 403).
- `sortBy` — one of `createdAt|updatedAt|priority|title`; `sortOrder` is
  `asc|desc` (default sort is `createdAt desc`). Legacy `sort` supports the
  same fields with an optional `-` prefix. Other values → 400.
- `page` (default 1, ≥1), `limit` (default 10, maximum 50; larger values are
  capped at 50).
- `archived=true` — ADMIN only (USERs always see non-archived).

## Categories

| Method & endpoint | Authorization | Request parameters/body | Success | Possible errors |
| --- | --- | --- | --- | --- |
| `GET /api/categories` | Authenticated USER or ADMIN | No parameters | 200 `{success:true,data:[activeCategories]}` | 401 unauthenticated/inactive |
| `GET /api/admin/categories` | Authenticated ADMIN | No parameters | 200 `{success:true,data:[allCategories]}` | 401 unauthenticated; 403 non-admin |
| `POST /api/categories` | Authenticated ADMIN | JSON: `{name*, description?}` | 201 `{success:true,data:category}` | 400 invalid data; 401 unauthenticated; 403 non-admin; 409 duplicate name |
| `PATCH /api/categories/:id` | Authenticated ADMIN | Path: category `id`; JSON: `{name?, description?}` | 200 `{success:true,data:category}` | 400 invalid data/id; 401 unauthenticated; 403 non-admin; 404 missing category; 409 duplicate name |
| `PATCH /api/categories/:id/status` | Authenticated ADMIN | Path: category `id`; JSON: `{isActive:boolean}` | 200 `{success:true,data:category,referencingIssues:number}` | 400 invalid data/id; 401 unauthenticated; 403 non-admin; 404 missing category |
| `DELETE /api/categories/:id` | — | No request accepted | — | 404; categories are never physically deleted |

Inactive categories cannot be chosen for new issues or recategorization;
existing issues keep their references; category mutations write AuditLog
entries.

## Comments attached to issues

| Method & endpoint | Authorization | Request parameters/body | Success | Possible errors |
| --- | --- | --- | --- | --- |
| `GET /api/comments?issueId=:id` | Authenticated and issue-visible | Query: `issueId` | 200 `{success:true,data:[comments]}` in chronological order (oldest first) | 400 invalid id; 401 unauthenticated; 404 missing or not visible |
| `POST /api/comments` | Authenticated and issue-visible | JSON: `{issue:ObjectId, content:string}` | 201 `{success:true,data:comment}` | 400 invalid data; 401 unauthenticated; 403 CSRF; 404 missing or not visible |

## Users (activation)

| Method & path | Role | Notes |
| --- | --- | --- |
| `PATCH /api/admin/users/:id/status` | ADMIN | `{isActive: boolean}`; self-deactivation → 400; audited; deactivated users: login 401 (generic), live sessions 401, assignment rejected; records preserved |

## Activity & audit

`Activity` (per issue): `CREATED, UPDATED, STATUS_CHANGED, PRIORITY_CHANGED,
CATEGORY_CHANGED, ASSIGNED, REASSIGNED, ARCHIVED, RESTORED` (+ reserved
`COMMENTED`) with `changes:[{field,from,to}]`, actor and timestamps.
Append-only — no write endpoints exist. `AuditLog` covers
`USER_ACTIVATION_CHANGED` and category create/update/status changes.

## Dashboard

`GET /api/dashboard/stats` (auth): canonical uppercase counts,
archived-excluded, visibility-scoped (USER: own+assigned; ADMIN: global):
`{total, open, resolved, OPEN, IN_PROGRESS, RESOLVED, CLOSED}`.

## Migration runbook (legacy lowercase enums → uppercase)

1. **Backup** the Mongo database (e.g. `mongodump`).
2. Inspect: `npm run migrate:enums --prefix server -- --dry-run`
3. Apply: `npm run migrate:enums --prefix server` (idempotent; safe to
   re-run). Unknown values are printed and left untouched; add `--strict`
   in CI to fail when unknowns remain.
4. Verify counts in the summary output; spot-check issues via the API.
5. **Rollback:** restore the backup, or apply the inverse map
   (`OPEN↔open`, `IN_PROGRESS↔in-progress`, etc.) — the mapping is lossless.

Application code also normalizes on write (setters) and on read
(`toJSON`), so mixed pre/post-migration data reads canonically; the script
exists to make the stored data canonical.

## Transactions & consistency

Issue writes and their activity records run in a Mongo **transaction** when
the deployment supports it (replica set / Atlas / sharded —
`server/src/utils/transactions.js` detects via `hello.setName`): either both
commit or both roll back. On **standalone MongoDB** transactions are
unavailable, so the service falls back to ordered sequential writes (issue
first, then activity) and logs a one-time warning. Documented limitation:
on standalone, a failure between the two writes leaves the issue change
without its activity entry until reconciled manually — atomicity is
explicitly **not** claimed there. Deploying a replica set (Atlas default)
enables full atomicity with no code change.

## Breaking changes vs the previous stub

- Enums are uppercase in storage and responses (input still case-insensitive).
- `PUT /api/issues/:id` removed → scoped `PATCH` endpoints above.
- `DELETE /api/issues/:id` now archives (soft) instead of hard-deleting.
- Stranger/non-visible issue access returns 404 (previously readable).
- Dashboard counts are visibility-scoped and archived-excluded.
- List responses gain `pagination`; single-issue responses unchanged in shape (`{success, data}`).
