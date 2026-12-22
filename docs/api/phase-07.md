# Maintenance and asset lifecycle API

The routes below use `/api/v1/maintenance`, server-managed sessions, and the configured application origin for mutations. Generated OpenAPI is available at `/api/v1/docs-json`. List endpoints accept `page` and `pageSize`.

| Route | Contract |
|---|---|
| GET / | Ticket queue, scoped before pagination. Filters include `status`, `priority`, `locationId`, `categoryId`, `departmentId`, `from`, `to`, and `overdue=true`. Date filters use UTC report dates. |
| POST / | Submit `assetId`, `operationKey`, `category`, `priority`, `description`, and optional base64 `photo` (PNG or JPEG, 128 KiB). Returns the active ticket ID. |
| GET /{id} | Ticket context and permission-filtered service events. Employees see their own report content only. |
| GET /photos/{eventId} | Authorized attachment download with an opaque filename. |
| GET /choices/assets | Assets available to the employee in custody or in the inventory or IT operator's scope. |
| GET /choices/technicians?assetId={id} | Active technicians whose grant covers the asset. |
| POST /{id}/transition | `action` and `notes` are required. Triage and plan accept `assigneeId`, `vendorId`, and `scheduledOn`. Triage can set `lockAsset`. Work and resolve accept optional `cost` as a decimal string. Resolve requires `condition` and `serviceOn` and accepts `nextServiceOn` and `warrantyThrough`. Close requires `inspected=true` and `intakeConfirmed=true` if no employee holds custody. |
| GET /alerts | Scoped equipment with a recorded warranty or service date expired or within 30 days. |
| GET /report.csv | Staff export with the queue filters, UTC timestamps, a 10,000-ticket cap, and spreadsheet-safe text. |
| POST /assets/{id}/retirement-requests | Submit `operationKey`, `category`, `reason`, `disposition`, and optional `custodyException` for the current assignment. |
| GET /retirements | Scoped requests and permitted next actions. |
| POST /retirements/{id}/actions | Send `action` as `clear`, `approve`, or `reject`, with `reason`. For clearance, use an evidence reference. |
| GET /clearance-policy | Active office settings for global administrators. |
| POST /clearance-policy/{siteId} | Global administrator sets `required` to a boolean, with audit evidence. |

Ticket categories are HARDWARE, SOFTWARE, SAFETY, PREVENTIVE, and OTHER. Priorities are LOW, NORMAL, HIGH, and URGENT. Retirement categories are UNSERVICEABLE, LOST, and OBSOLETE. Dispositions are RECYCLE, DISPOSE, DONATE, and WRITE_OFF. Loss uses WRITE_OFF.
