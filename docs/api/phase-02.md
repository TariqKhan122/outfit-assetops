# Phase 02 API contract

The API supplies OpenAPI JSON at `GET /api/v1/docs-json`. The browser uses the same-origin `/api/v1` relay. Protected operations authenticate the `assetops_session` cookie. Mutating operations require an Origin header exactly matching APP_ORIGIN. Use the application origin for browser and local HTTP clients. Responses use no-store and include a request ID.

## Generated contract (QA-03)

The backend build uses the existing TypeScript compiler to derive response schemas from awaited controller return types and writes `dist/config/responses.json`. Use the backend package build to refresh it after controller changes. The runtime combines this artifact with Nest route metadata, documented query/body fields, file media types and shared responses at `/api/v1/docs-json`. There is no production compiler dependency. No live records are used in generation.

- Success follows the controller's actual HTTP status. JSON schemas describe returned fields, nullable and role-dependent projections, and enum states. CSV and binary responses declare media types. HTTP 204 has no response body.
- The API returns `X-Request-Id`. Errors carry `code`, `message`, `requestId` and optional `errors` for row validation. The SRS example uses `fieldErrors`. Existing clients use `errors`. Validation uses 400. Conflicts use 409. An unavailable database can return 503.
- Use the server-provided session cookie and the exact application Origin on mutations. Protected resources can return 401, 403 or a non-disclosing 404. Authentication throttling can return 429. Uploads may return 413 or 415. The existing 415 response uses the generic fallback code.
- For example, `POST /api/v1/procurement/requests/{id}/review` accepts `{"decision":"APPROVED","reason":"Stock requirement confirmed"}` for an eligible submitted request and an independent authorized reviewer. Use the response header as the audit correlation filter. Approval does not automatically issue an order.

## Identity and administration

| Method and path under /api/v1 | Request and result |
|---|---|
| GET /health/live | Public liveness. Returns `{ "status": "ok" }`. |
| GET /health/ready | Public readiness. Returns `{ "status": "ready" }` after a PostgreSQL probe or 503. |
| POST /auth/login | Email and password. Returns 204 and a session cookie on success, 401 for invalid/inactive accounts, 429 when throttled. |
| GET /auth/me | Returns safe account ID, email, employee ID and scoped grants. |
| POST /auth/logout | Revokes the current server session and clears the cookie. Returns 204. |
| POST /auth/change-password | Current and new password. Revokes existing sessions and clears the cookie. Returns 204. |
| POST /auth/redeem-access | One-time token and new password. Returns 204. |
| GET /users | Global administrator only. Lists accounts and grants with `page` and 25 rows per page. |
| POST /users | Global administrator supplies email and optional employeeId. Returns the new user and a single-use invitation in the response. |
| PATCH /users/{id} | Global administrator supplies `active` (boolean). Deactivation revokes sessions and codes. |
| PUT /users/{id}/grants | Global administrator replaces grants. Each grant has role and applicable siteId, departmentId and locationId. The target's old sessions are revoked. |
| POST /users/{id}/reset-access | Global administrator issues a single-use reset token and invalidates the old password and existing sessions. |

Invite and reset responses contain a temporary access code. Share the code only through an approved private channel. The recipient enters it at /activate. Never place access codes in URLs, tickets, or retained logs.

## Directory

Replace `{directory}` with `sites`, `departments`, `locations` or `employees`.

| Operation | Behavior |
|---|---|
| GET /{directory} | Search `q` against name and code. Use `page`, `pageSize` (1–100), `status` (active, archived, all), `siteId` where pertinent and `departmentId` for employees. Totals use the query's scope and filters. |
| GET /{directory}/{id} | A permitted record by UUID. Inaccessible and missing records both return 404. |
| POST /{directory} | Global administrator creates a record. |
| PATCH /{directory}/{id} | Global administrator updates supplied fields. |
| DELETE /{directory}/{id} | Global administrator archives the record. Returns 204 or 409 when active dependencies prevent archival. |
| POST /employees/import/preview | Supply `{ "csv": "..." }`. Returns total, valid count, row errors and zero imports. |
| POST /employees/import | Revalidates all rows on the server. Imports atomically or returns row errors without changes. |

Use code and name on sites, departments and locations. Sites accept currency and timeZone, defaulting to PKR and Asia/Karachi. Departments and locations require siteId. Locations may specify parentId in the same site. Employees require employeeNumber, displayName, email, siteId and departmentId, with optional locationId. For employee CSV use the header `employeeNumber,displayName,email,siteId,departmentId,locationId`. Supply UUIDs for existing active records. Imports are bounded to 250 records and 128 KiB. CSV error row numbers identify logical records including the header.

Errors provide code, message and requestId. CSV validation can add an errors array. Common status codes include 400 for invalid fields, 401 for missing or invalid sessions, 403 for origin or role rejection, 404 for missing or out-of-scope records, 409 for a conflict, 413 for size, 429 for throttling and 503 for unavailable infrastructure.
