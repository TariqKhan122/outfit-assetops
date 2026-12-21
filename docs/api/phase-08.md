# Insights, reminders, and audit API

Routes use `/api/v1/insights` and the existing server-managed session. Mutations require the configured application origin. Generated OpenAPI is served at `/api/v1/docs-json`.

| Method and route | Contract |
|---|---|
| GET /dashboard | Role-scoped KPI counts with their report and exact drill-down filters, plus pretax monetary totals by basis and currency. |
| GET /reports | Report names and supported state filters for the current actor. |
| GET /facets/{report} | Office, location, department and item-category options present in the actor's scoped report. |
| GET /reports/{report} | Scoped page of rows and total. Accepts `page`, `pageSize`, `siteId`, `locationId`, `departmentId`, `categoryId`, `id`, supported `status`, `from`, and `to`. Custody, maintenance, and open orders support `overdue=true`. Maintenance supports `backlog=true`. |
| GET /exports/{report} | CSV over the same filters. Pagination does not limit the export. A request can export up to 10,000 rows. |
| GET /audit | Scoped, redacted history. Filters include `actorId`, `action`, `resource`, `resourceId`, `correlationId`, `from` and `to`. |
| GET /audit.csv | Authorized CSV of the same audit filters. |
| GET /inbox | Recipient inbox with unread count. Supports `unread=true` and pagination. |
| POST /inbox/{id}/read | Marks one visible notification as read. |
| POST /inbox/read | Marks the current actor's visible notifications as read. |
| GET /reminder-runs | Paginated recent success or failure evidence for global administrators. |

Report dates are inclusive office-local dates, converted to half-open UTC intervals per office. Audit dates are inclusive UTC dates. Timestamps in CSV are UTC. Current balances and other undated rows do not match historical date bounds. The report shows only applicable dimensional values. Financial amounts are returned as decimal strings.
