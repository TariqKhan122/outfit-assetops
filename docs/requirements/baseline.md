# Outfit AssetOps requirements baseline

Revision 1.1, Phase 00 review candidate. Source is the supplied 27-page SRS and Engineering Blueprint v1.1. The project owner's approved architecture and discovery decisions govern this revision. The policies below are planned operating rules. Stakeholders still need to confirm the actual work practices and pilot readiness.

## Pilot and scope

One company and one Lahore office in Punjab, Pakistan. Support multiple departments, rooms and nested storage locations. Keep the site model and scope checks extensible. Default to configurable PKR and Asia/Karachi, store timestamps in UTC, and keep currency explicit on money records. Use fictional development, demo and test data. Production onboarding requires approved, validated imports and reconciled opening balances.

Include catalog, directory, vendors, purchasing, receipts, serialized assets, consumables, stock operations, requests, custody, maintenance, notifications, audit and reporting. Include printable opaque QR/barcode labels, governed invoice and delivery-note attachments and scheduled reminders. Defer stock reservation unless traceability establishes a mandatory dependency. Default available stock to on-hand when reservations are disabled. External vendor ordering/payment, depreciation, payroll, live ERP/HRM integration, multi-tenancy, native mobile, tracking/telemetry and automated email are outside the pilot baseline. Proposed preventive maintenance cost breakdown is optional pending cadence and reporting needs.

## Policy refinements

- Independent approval, scoped alternates and audited direct issue are required. Role combinations never override self-approval restrictions.
- Link shortages from an approved employee request line to an approved procurement source line. Preserve demand, purchase authorization and fulfillment separately. A receipt adds eligible inventory. Only a fulfillment posting reduces outstanding employee demand. Multiple partial receipts and fulfillments must reconcile to approved quantities.
- For cross-department fulfillment, require explicit destination department and source-location authority on the operation. Keep employee visibility owned and record source location, beneficiary department, issuer, authorization and reason. Deny implicit scope expansion.
- Attachments use private storage, scoped downloads, allowlisted type/size, scanning policy, disposition and audit metadata. Confirm operational limits and retention before rollout. Labels expose an opaque identifier or route and resolve through normal scoped access.
- Monetary fields use decimal values and explicit currency. Default to one pilot reporting currency. Changes to defaults preserve historical amounts and timestamps. Define office-local range filters as half-open intervals translated to UTC.
- Required UX includes operation-specific loading, empty, success, validation, forbidden, conflict and error states, plus keyboard and responsive interaction. Dashboard figures derive from stored domain relationships.

## Source requirements

The following source requirement text preserves the SRS identifiers and acceptance conditions. Phase 00 refinements above and the decision register govern approved choices among source options.

### SRS page 5

- **FR-A01** SHALL login/logout with secure server-managed sessions, protected routes, session expiry and revocation. Invalid/inactive account denied; logout invalidates prior session.
- **FR-A02** SHALL enforce scoped permission policy on every protected API. A user trying a foreign site/department or another employee's resource receives 403 or non-disclosing 404.
- **FR-A03** SHALL allow authorized admin to create/invite users, deactivate/reactivate, reset access and assign role/scope; deactivation revokes sessions. No public registration.
- **FR-A04** SHALL support password change, controlled recovery/invitation with single-use expiring tokens (or documented admin reset if SMTP not approved), and rate-limit sign-in attempts.
- **FR-A05** SHALL record security and control events (login failure, access change, session revocation) without logging credentials or tokens.
- **FR-D01** SHALL maintain employee ID, name, business email, department, status and optional office/location. Unique employee ID; inactive employee cannot receive new assets.
- **FR-D02** SHALL maintain office sites, nested storage locations (optional parent), departments and user scope. Reject invalid cross-site relationships and archive with dependencies.
- **FR-D03** SHALL provide paginated, searchable directories with filters and authorized create/edit/archive actions. Import preview validates all rows before commit.

### SRS page 6

- **FR-C01** SHALL create categories and item models with unique SKU, name, tracking type, unit, manufacturer/model if applicable, active status, reorder settings by location. Duplicate normalized SKU rejected.
- **FR-C02** SHALL maintain vendors with business contact, status and notes; archived vendor cannot be chosen for new orders, but old orders remain accessible.
- **FR-C03** SHALL create serialized asset units from approved receipt or opening-balance workflow. Record tag, optional serial, purchase reference, warranty expiry, condition and location. Reject duplicate tag and invalid tracking type.
- **FR-C04** SHALL provide inventory overview by SKU/location with on-hand, reserved (if reservation enabled), available and incoming. Available = on-hand minus reserved; incoming excluded.
- **FR-C05** SHALL expose an asset detail timeline: receipt, moves, custody, condition, maintenance and retirement; display actor and timestamp with permission-filtered evidence.
- **FR-C06** SHALL support CSV catalog and opening balance import with dry-run, field errors by row, duplicate detection, authorization checks and all-or-nothing posting for a bounded batch.
- **FR-C07** SHOULD generate printable asset tag labels with QR or barcode containing an opaque tag/route identifier, not employee PII. Scan or manual search resolves permitted asset.
- **FR-C08** SHALL allow low-stock threshold per SKU/location and clear status for archived/unavailable items. No automatic restock movement without receipt.

### SRS page 7

- **FR-P01** SHALL submit purchase requests with requester, department, purpose, item, quantity, desired date and optional estimate. DRAFT -> SUBMITTED. Invalid or inactive SKU rejected.
- **FR-P02** SHALL approve/reject submitted requests with reason; applicant cannot approve own request. Approval and actor are retained; rejection permits revised new submission.
- **FR-P03** SHALL create purchase orders from approved request(s) or approved direct exception; record vendor, PO number, qty, unit cost, currency, expected date and notes. Order quantities cannot exceed approved quantities absent exception.
- **FR-P04** SHALL support PO approval/issue, cancellation before receipt, partial receipts and closure. Received quantity must never exceed ordered quantity absent explicit approved revised order.
- **FR-P05** SHALL receive PO lines into eligible location with quantity, receipt reference, date, condition; serialized lines require one unique tag per received unit. Consumables create positive receipt ledger entries.
- **FR-P06** SHALL handle damaged/incorrect goods through rejection/quarantine, reason and authorized vendor-return workflow; rejected qty does not become available stock.
- **FR-P07** SHALL allow receipts detail, open order status, overdue orders and authorized CSV export. Receipt reversal is compensating, not editing or deleting original posting.
- **FR-P08** SHOULD support attachment metadata for invoices/delivery notes with file size/type, scoped access and retention decision; no payment or tax filing.

### SRS page 8

- **FR-I01** SHALL allow employee to request consumable quantity or equipment model for their permitted department, purpose and desired date. Submit, approve/reject, cancel before fulfillment.
- **FR-I02** SHALL allow authorized staff to fulfill approved request partially or fully. Stock issue references requester/location, request and quantity; unavailable stock yields conflict without mutation.
- **FR-I03** SHALL assign one IN_STOCK serialized asset to one active employee; record handover time, condition, issuer, recipient, expected return if applicable. Already assigned asset yields conflict.
- **FR-I04** SHALL present employee custody list and acknowledgment action; show acknowledgment pending/completed and audit event; acknowledgment cannot move asset or erase issuer.
- **FR-I05** SHALL request and process return of active asset assignment with intake timestamp, condition inspection, reason, custody closure and target location; preserve historical assignment.
- **FR-I06** SHALL restock good returned equipment or send damaged equipment to quarantine/maintenance; returned consumables only if unused and approved, through positive stock movement with original issue reference.
- **FR-I07** SHALL support offboarding checklist of outstanding assets, escalations for overdue return, loss/damage exceptions with authorized disposition. No silent closure from employee deactivation.
- **FR-I08** SHALL show request history with requested, approved, fulfilled and pending quantities; prohibit fulfillment above approved quantity.

### SRS page 9

- **FR-S01** SHALL post consumable receipts/issues as immutable movements with item, location, signed quantity, reason, source reference, actor and timestamp. Ledger reconciles to balance.
- **FR-S02** SHALL transfer stock between locations as linked debit/credit in one transaction. Reject same location, out-of-scope location, insufficient quantity or inactive SKU.
- **FR-S03** SHALL transfer available serialized assets between locations through audited location event; assigned assets cannot be silently moved without custody process.
- **FR-S04** SHALL initiate stock count with snapshot/version, counted quantity and variance per SKU/location; support physical asset presence/condition counts.
- **FR-S05** SHALL require approval and reason for variance correction; post signed adjustment once. If intervening stock movement changes baseline, require refresh/recount before approval.
- **FR-S06** SHALL allow opening balances with import/approval, explicit source and reference. No arbitrary direct stock balance editing.
- **FR-S07** SHALL expose movement ledger filters (time, item, location, type, source, actor) and authorized export. Correct errors via linked reversal, validating nonnegative resulting balance.
- **FR-S08** SHALL prevent duplicate posting using unique operation/idempotency key plus transaction locks or atomic conditional updates. Replayed same operation returns original outcome; incompatible replay conflicts.

### SRS page 10

- **FR-M01** SHALL allow employee or inventory staff to report fault for permitted asset; capture category, description, priority, photo optional and reported date. Create ticket without exposing unrelated employee data.
- **FR-M02** SHALL allow technician to triage, assign, schedule and record diagnostics, work performed, status, vendor, cost and completion. Enforce allowed transitions and authorized actor.
- **FR-M03** SHALL mark asset unavailable when inspection or maintenance requires it, preserving current custody if still with employee; prohibit new assignment while unavailable.
- **FR-M04** SHALL record service completion, condition check, warranty/service dates and next service due. Asset returns to stock only after physical intake/inspection; if still assigned, restores eligible assigned condition.
- **FR-M05** SHALL support approved write-off/retirement for unserviceable, lost or obsolete assets. Record reason, approver, date, disposition and close active custody only with explicit exception.
- **FR-M06** SHALL display maintenance queues, ageing, warranty expiry alerts, service history and overdue work; export authorized reports.
- **FR-M07** SHOULD add cost breakdown and scheduled preventive maintenance reminders when stakeholder confirms cadence. No automatic repair purchasing.

### SRS page 11

- **FR-R01** SHALL dashboard scoped counts: available serialized assets, active assignments, assets in maintenance/quarantine, consumable SKU/location low stock, pending approvals, open POs, overdue returns. Values reconcile with list filters.
- **FR-R02** SHALL support inventory register, stock movement, custody, stock variance, procurement and maintenance reports with date/location/department/category filters as applicable.
- **FR-R03** SHALL provide safe scoped CSV exports using current filters, UTC date boundaries clarified, escaping formula-leading cells; log report/export actor and filters, not data contents.
- **FR-R04** SHALL present accessible charts with visible units and meaningful empty/zero states. Purchase totals sum posted receipt or ordered value distinctly; never combine incompatible currency.
- **FR-N01** SHALL create in-app actionable notifications for pending approvals, low stock transitions, overdue returns, upcoming service and order overdue; deduplicate per event/window; mark individual/all read.
- **FR-N02** SHOULD support scheduled reminder job with explicit timezone/cadence, idempotent runs and observable failure; email opt-in only after service configuration and approval.
- **FR-U01** SHALL maintain append-only audit events for key mutations/approvals/status changes, actor, affected resource, timestamp, correlation ID, redacted change summary and reason. No update/delete API for normal users.
- **FR-U02** SHALL allow authorized auditor to filter audit trail by resource, actor, action and date; export scoped evidence. Sensitive details masked; diagnose via correlation ID.

### Nonfunctional requirements (SRS p. 17)

- **NFR-01** Security: secure HTTP-only same-site cookies over HTTPS, hashed opaque session tokens, appropriate bcrypt/Argon2 password hashing, rotation/revocation, origin/CSRF protections, strict input validation, rate limits, no secrets in logs/commits.
- **NFR-02** Authorization: backend denies by default; tests for every protected resource and operation, role/scope/ownership; no cross-site/department aggregation leaks.
- **NFR-03** Integrity: transactions and DB constraints prevent double assignment, negative stock, duplicate posting and over-receipt. Test concurrent operations.
- **NFR-04** Performance: proposed test dataset 10k assets, 50k movements, 100 concurrent users; target p95 standard lists under 500 ms API, reports under 2 s when bounded; confirm infrastructure, measure and report conditions.
- **NFR-05** Availability & recovery: target 99.5% monthly where hosted; proposed daily backups, RPO 24 h/RTO 4 h with restore rehearsal; sponsor approves SLA/cost. Do not claim actual SLA before measurement.
- **NFR-06** Accessibility: target WCAG 2.2 AA design/testing; keyboard, labels, visible focus, contrast, non-color status, readable layouts. Report automated and manual findings, not blanket certification.
- **NFR-07** Privacy: minimum roster info, masked exports where needed, explicit retention decision; deduplicate/redact audit changes. Restrict files and logs; approved deletion/retention policy, no production seed.
- **NFR-08** Maintainability: strict TS, formatter/lint/typecheck, modular services, documented ADRs, migrations, consistent API errors, deterministic tests and CI builds.
- **NFR-09** Compatibility: current desktop Chrome/Edge/Firefox and responsive mobile browser baseline; validate selected support matrix.
- **NFR-10** Observability: structured redacted logs, request IDs, liveness/readiness, error tracking and backup/job alerts; no PII/secret exposure.

### Business rules (SRS p. 4)

- **BR-01** Every inventory item is either SERIALIZED or CONSUMABLE. Changing tracking type after transactions is prohibited. •
- **BR-02** A serialized unit has a unique permanent asset tag, item model, condition, state and location or custody. Never reuse retired tags. •
- **BR-03** Stock quantity is always a nonnegative integer in base unit for MVP; no fractional stock. One SKU/location balance per item. Unit conversions outside MVP. •
- **BR-04** Posted movements cannot be edited/deleted. Correct through linked compensating transaction, authorization and reason. •
- **BR-05** Stock posting, asset state, assignment update and audit record commit in one database transaction. Failure leaves no partial update. •
- **BR-06** Every operation checks role AND record scope; UI navigation does not grant access. No self-approval when segregation is required. •
- **BR-07** Archive reference records only; preserve inventory and financial history. Prevent archive where active obligations depend on the record. •
- **BR-08** Use server-generated timestamps in UTC; present in approved office time zone. Use decimal money, integer quantities and explicit currency. Store no authentication secrets in clients or logs.

## Source details carried forward

Use SRS pages 8–10 for the full request, custody, asset and ticket transition rules, including cancellation of unfulfilled remainder, inspection and quarantine, reopen with reason and one maintenance lock per asset. Use the access matrix on page 12 as the role baseline and publish the exact route, record and field policy in Phase 02. Use page 13 for screen behaviors and design requirements, pages 15–16 for relational and API contract detail, and pages 17–19 for threat controls, evidence, and operating procedures. These details remain in scope alongside the identified requirements.

Low stock means available quantity is at or below the location reorder point for an active SKU. Count SKU/location pairs. An overdue return has an active assignment and a due date before the current office date. The maintenance backlog includes open, triaged and in-progress tickets. Open order quantity is ordered less accepted and cancelled quantity. Label receipt costs and ordered costs separately. Inventory valuation requires an approved method.
