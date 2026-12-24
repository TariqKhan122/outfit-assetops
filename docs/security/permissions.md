# Phase 02 permission policy

| Capability | Permission and scope |
|---|---|
| Liveness, readiness and API description | Public; minimal responses and no account or data access |
| Login and redeem access | Public entry points with exact Origin check and throttles |
| Own session, sign out and password change | An active user and unexpired, unrevoked server session |
| List, invite, reset and deactivate accounts or replace grants | Active global administrator with a valid session. Self-deactivation, own grant replacement, and self-reset through the admin route are disallowed. |
| Read sites | Global administrator or inventory, manager and auditor grants for that site |
| Read department or location | Global administrator or a directory reader grant that covers the record. A grant restricted to the other scope dimension must also name the desired record to list it. |
| Read employees and employee totals | Global administrator, inventory/manager/auditor grant meeting every restriction on that grant, or employee permission for own record |
| Change directories and import the employee roster | Global administrator |

Each role grant holds its own scope. Combining roles cannot borrow another role's access to a site, department, location or action. Directory mutation is centralized with administration in this phase. Procurement and IT roles receive operational permissions when their domains are implemented. Business approval remains independent of technical administration and the database disallows self-approval.

Account activation and reset use 30-minute one-time tokens. PostgreSQL stores SHA-256 digests of random 256-bit session and activation tokens. Passwords use versioned Argon2id profiles with individual salts and constant-time comparison. Sessions expire after eight hours, are created on login, and are revoked on logout, reset, password change, grant changes and deactivation. Production requires an HTTPS application origin and uses Secure, HttpOnly, SameSite=Lax cookies. Body size is bounded. API failures expose a correlation ID and generic server errors.

Authentication reserves attempts before password verification. Successful transactions refund their reservations. A 15-minute window covers 10 failures per account and account/address pair, 40 per login address and 25 per address for each of password changes and access-code redemption. Changes also use the user and pair limits. Above a threshold, the next verification can still succeed. Further attempts are paced across API instances at one per 15 seconds per pair, three seconds per account and one second per address. Denied bursts return 429 without extending the window. Sustained attacks can still compete for recovery slots. Monitor throttling and enforce independent edge capacity limits.

The default identity is the API socket peer. Forwarding is off by default. For a private reverse-proxy deployment only:

1. Restrict Next.js to the trusted ingress. Strip any user-provided X-Real-IP and overwrite it with a single validated connection address. Never append a forwarding chain.
2. Set ASSETOPS_TRUST_INGRESS=true on Next.js only after blocking direct access. Restrict the API to the relay and set ASSETOPS_TRUSTED_PROXY_IP to its exact socket IP on the API. Do not trust an address shared with untrusted processes.
3. Verify distinct client identities and spoof rejection through the actual ingress before onboarding. Invalid or absent headers fall back to the peer. X-Forwarded-For is ignored. Without that topology, failed requests can share the relay budget.

Recovery uses administrator-provided access codes while email and SSO remain undecided. Set retention for audit, throttle and expired session records before production onboarding.

The interface labels the existing `MANAGER` role **HR Officer**. The legacy `HR` grant is excluded from session authorization and cannot be newly assigned. Historical grants and records are retained.

## Phase 03 catalog and inventory permissions

| Operation | Policy |
|---|---|
| Read item and category catalogs | Authenticated catalog roles including employees. |
| Change categories and items; validate or commit catalog CSV | Global administrator or a site-wide inventory grant. |
| Read and change vendors | Scoped staff can read. Write requires a global administrator or site-wide procurement grant. |
| Manage storage locations | Global administrator or the inventory grant covering the site and the location action. A site-wide grant is required to create a location. |
| Read consumable balances and opening records | Global administrator or inventory, manager, auditor, IT and procurement grants covering the location. Department-only grants do not expose shared location quantities. |
| Read serialized assets and printable QR labels | Global administrator; scoped inventory, manager, auditor and IT grants; or an employee with active custody. Procurement supplies read access to catalog and stock balances. |
| Change reorder rules and submit opening reconciliations | Global administrator or inventory grant covering the storage location. |
| Approve, reject and post opening reconciliation | Explicit location-scoped MANAGER grant and a different user from the submitter. Global administration alone does not grant approval. |

A department-scoped asset reader may read a record only when current custody belongs to that department. Employee views omit purchasing evidence and staff-only history fields. Direct lookups and QR scans apply the same asset scope. QR labels carry an opaque ID in the authorized application route.

## Phase 04 procurement permissions

| Action | Rule |
|---|---|
| Draft or submit a purchase request | Employee in their own department or authorized staff in scope. Only the requester edits and submits their draft. |
| Review purchase requests and approve or cancel purchase orders | Independent manager with the record's department and site scope. |
| Draft or issue purchase orders | Procurement grant in the order department and site, with independent approval required for issue. |
| Receive goods | Inventory grant covering the purchase order and destination location. |
| Reverse receipts or record vendor returns | Manager in scope and different from the original receiver. |
| Read and export orders or receipts | Authorized roles in the associated scope. Location-specific inventory access limits the records and quantities shown. |
| Attach and rescan documents | Scoped procurement on purchase orders, or scoped inventory and procurement on receipts. |
| Download documents | Scoped parent read permission, clean scan status, and unexpired retention. Secure bytes are never in list or detail JSON. |

## Administrator reconciliation pending (SRS-03)

The proposed v1.1 access matrix on page 12 assigns technical administration and scoped operational reading to ADMIN. It assigns stock posting to inventory and independent approval to managers. The implemented matrix has exceptions. The review distinguishes an administrator alone from someone with separate business grants.

| Area | Current enforcement | Disposition |
|---|---|---|
| Purchase requests, orders and receipts | Global read access. Request creation requires a request-author grant or a linked employee grant in the appropriate department. Procurement, receiving and manager review use explicit business grants. | No automatic purchasing, receipt or approval authority. Confirm whether global reads should be narrowed to assigned offices. |
| Opening balances and reorder settings | Global administrators can submit an opening reconciliation and maintain reorder rules through inventory write access. Opening review and posting require a separate, independent manager. | Confirm the opening submission exception and whether reorder settings are catalog configuration. |
| Transfers and counts | Global administrators satisfy inventory authority at both transfer locations and can create counts or recounts. An authorized count owner may record and submit. Approval and reversal require independent scoped manager authority. | This exceeds the proposed read-only transfer/count role. Confirm whether these operations require a separate INVENTORY grant. |

Evidence is in the API policies for procurement (`hasGrant`, `mayRequest`), inventory (`inventoryWrite`, `mayReview`) and stock control (`permitted`, `requireStockRole`). No grant or permission changed in QA-03. Sponsor and inventory, procurement and platform owners should record their resolution against Q05?Q06 before changing policy or treating the exception as approved.

## Phase 05 employee requests and custody permissions

| Action | Rule |
|---|---|
| Draft and submit an employee request | An active employee can request for their own department. |
| View and review employee demand | Employee ownership, scoped staff read access, or global admin reading. Approval and rejection require an independent departmental manager. |
| Direct-issue employee picker | Global administrator read access or one inventory grant matching the active site, department and any location restriction. Other roles use their normal directory or request routes. |
| Post handover or link uncovered demand to procurement | A single inventory grant must cover the employee department and source location. Direct handovers require a documented reason. |
| Read assets, consumable issues and cases | Own employee records or permitted staff scope. Historical custody is anchored to the issue location and department. |
| Acknowledge asset custody | Assigned employee only. An acknowledgment never moves or closes custody. |
| Open a return or exception | Record owner or inventory officer covering the source location and department. |
| Inspect a physical asset return | Scoped inventory officer with authority for the original issue context and intake location. |
| Approve a consumable return or loss/damage disposition | Independent scoped manager. Consumable returns require physical confirmation that goods are unused. |
| Escalate overdue or offboarding custody | Inventory officer in scope. Creates at most one escalation per assignment and notifies scoped managers. |

## Phase 06 stock control permissions

| Operation | Access |
|---|---|
| Transfer stock or an available serialized asset | Inventory grant at both locations, or global administrator. |
| Read transfers | A stock reader in scope at both locations, or global administrator. |
| Start counts or linked recounts | Inventory grant at the counted location, or global administrator. |
| Record and submit a count | The count owner with current inventory authority at the location. |
| Review a count or post a reversal | A scoped manager who differs from the initiating actor. Transfer reversals require manager authority at both locations. |
| Read counts, ledger and reconciliation or export CSV | Location-scoped inventory, manager, auditor, IT or procurement grant, or global administrator. |

The API applies scope before returns, totals or export. Department-only grants do not confer shared stock access.


## Phase 07 maintenance and retirement permissions

| Operation | Access |
|---|---|
| Report a fault | Employee holding the equipment, or inventory or IT in asset scope. |
| Read ticket and photo history | Reporter sees only their own fault evidence. Inventory, managers, IT, auditors and global administrators can view permitted staff evidence. |
| Triage, manage, inspect and release | IT grant covering the asset. The selected technician must also be active and in scope. |
| Propose retirement | Inventory or IT grant covering the asset. |
| Record clearance | IT grant covering the asset. |
| Approve or reject retirement | Scoped manager independent of the request author. Active custody requires an explicit exception tied to that assignment. |
| Read retirement, warranty, service alerts or export maintenance reports | Scoped inventory, manager, IT and auditor grants or global administrator. |
| Set site clearance policy | Global administrator. |

Scope evaluates site, location and active custody department together. Fault photos are returned as downloads through an authenticated route.


## Phase 08 analytics, notifications, and audit permissions

| Surface | Permission |
|---|---|
| Dashboard, reports, facets, CSV | The relevant report role and scope apply before aggregation and export. Employees see their own active inventory custody and custody history. Department-only grants do not authorize shared stock movement or variance reports. |
| Purchase amounts | A grant that covers the order outside location-only receiving scope. |
| Pending approvals | Scoped managers see decisions they can independently review. Global administrators may inspect operational counts. |
| Inbox and read updates | Current recipient plus the corresponding current audience grant. A notification cannot mutate another recipient's read state. |
| Audit list and CSV | Global administrators or auditors within their grant. Location-scoped auditors see only events with explicit matching location evidence. Unscoped security events require global administration. |
| Reminder run status | Global administrators. |

Dates on operational reports use the office timezone. Audit dates and CSV timestamps use UTC. Audit projection keeps structured change evidence and omits raw reason text and credentials.

## HR resource request authorization

The **HR Officer** is the display name of the existing `MANAGER` role, not a separate role. In the shared Requests & custody workspace, an HR Officer may review employee requests within the granted site and any department restriction, check stock within applicable scope, and independently approve or reject requests. A decision requires a reason; the applicant cannot approve their own request.

Request-linked fulfillment, stock handover and shortage-to-procurement initiation require an `INVENTORY` grant covering the employee department and source location. HR Officer approval alone does not authorize these actions. Purchasing approvals, receiving, stock adjustments and user administration remain subject to their respective permission rules above.

The legacy `HR` grant is ignored in session authorization and cannot be newly assigned. Its historical records are retained, but it confers no independent authority. The redundant HR desk and overview endpoint are retired. See the [HR resource request policy](../requirements/hr-resource-requests.md).
