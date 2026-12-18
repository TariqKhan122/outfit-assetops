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

The login limit is 10 attempts per submitted account and 40 per connection IP per 15 minutes. The development relay uses the backend peer address. Production ingress and trusted client-address handling require an approved topology before real-user rollout. Do not configure untrusted forwarded addresses. Recovery uses administrator-provided access codes while email and SSO remain undecided. Set the retention schedule for audit, throttle and expired session records before production onboarding.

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
