# HR resource request enhancement

## Existing coverage and extension

The original SRS, especially FR-I01–I08, FR-P02/P05, FR-N01, FR-U01 and SUP-01, already defines an employee request, independent review, partial issue, serialized custody, consumable ledger posting, acknowledgment, and shortage-to-procurement flow. Prisma already relates request lines to fulfillment and purchasing records. The gaps were dedicated HR authority, priority and notes, pre-decision stock visibility, role-specific queues, and notifications for request lifecycle and linked receipts. This enhancement uses those existing records and transactions.

## Proposed pilot operating policy

These are proposed workflow rules for stakeholder validation. The original approved SRS and decision register continue to apply.

- Grant HR at one site, optionally narrowed to a department. The role provides visibility into submitted and later employee requests in scope. Employee drafts remain private under HR-only authority.
- HR or an existing scoped manager can decide a request. The applicant and creator cannot self-approve, including holders of multiple roles. Reasons are mandatory. HR can post approved request-bound handovers and initiate linked shortages in its scope. HR-only authority grants no direct issuance, stock adjustment, purchase approval, receiving, or administrative access.
- Existing independent manager procurement approval, procurement order authority, and inventory receipt and return-inspection responsibilities still apply. A localized stock check is informational. Transactional stock and request guards decide whether a posting can proceed.
- Confirm which HR positions may post handovers, department scopes, escalation thresholds, segregation between HR decision and handover if the sponsor requires an additional approver, priority expectations, and personal-information retention before production.

## Stories and acceptance

| ID | Story | Acceptance |
| --- | --- | --- |
| HR-01 | As an employee, I can request equipment or consumables with quantities, reasons, priority, notes, and desired date. | Old rows default to Standard. Drafts are editable by the employee. Activity, decisions, order quantities, and handovers remain traceable. |
| HR-02 | As scoped HR, I can review a request and check live stock before deciding. | The HR dashboard, queue, request detail, and actions use the same HR grants for mixed-role accounts. Scope checks deny different departments/sites. Review requires a reason and an independent applicant. The request returns approved, rejected, or remaining quantities. |
| HR-03 | As scoped HR, I can use existing assignment and issue operations. | Valid serialized stock can be assigned once. A consumable can be partially issued. A second or conflicting post cannot exceed current stock or approved quantity. Employees acknowledge their own serialized handovers. |
| HR-04 | As scoped HR, I can send uncovered demand to purchasing and return to open requests after a receipt. | Linked requests use existing procurement approval, buying, and receiving. Accepted receipts notify HR. The receipt queue includes an open request only when the same line has fulfillment remaining and at least one positive net accepted receipt after corrections. Live availability governs the next action. |
| HR-05 | As an employee or scoped HR reviewer, I receive relevant notifications and can revisit the underlying request. | Employee decisions and handovers are owner-only. Submitted requests and linked receipts notify eligible HR reviewers. Audit events remain in the existing audit service. |

```mermaid
flowchart LR
    Employee["Employee submits resource request"] --> Review["Independent HR or manager review"]
    Review -->|Reject with reason| Closed["Employee notified"]
    Review -->|Approve quantities| Stock["Check scoped storage location"]
    Stock -->|Available or partial| Issue["Post issue or assignment"]
    Issue -->|Serialized| Acknowledge["Employee acknowledges custody"]
    Stock -->|Uncovered shortage| Purchase["Create linked purchase request"]
    Purchase --> Approval["Existing independent purchasing approval"]
    Approval --> Receiving["Inventory posts accepted receipt"]
    Receiving --> Queue["Notify HR and surface open request"]
    Queue --> Stock
```

## API and traceability

| Contract | Behavior |
| --- | --- |
| `GET /api/v1/custody/hr-overview` | HR-only counts for review, fulfillment, linked procurement, open after receipt, and fulfilled requests. Approval and receipt queues can overlap. |
| `GET /api/v1/custody/requests` | Supports priority and the FULFILL, PROCUREMENT, and RECEIVED queue filters. RECEIVED requires a still-unfulfilled line with positive net accepted receipts after reversals or returns. It represents receipt history rather than reserved stock. |
| `POST /api/v1/custody/requests` and draft PATCH | Accept `priority` (STANDARD, HIGH, URGENT) and optional `notes` up to 1,000 characters. Existing clients may omit both. |
| `GET /api/v1/custody/requests/:id/availability` | Requires request visibility and scoped location authority. Provide `lineId` and `locationId`. Returns the current serviceable or consumable count and paginated serialized choices when authorized to fulfill an approved request. |
| HR desk context | Use `desk=hr` on the existing request list, detail, availability, review, fulfillment and procure endpoints, and on permitted locations. Only the user's HR grants contribute. The dashboard applies that same scope without a query parameter. |
| Existing actions, fulfill and procure endpoints | Add only scoped HR permissions for review and request-bound operations. Existing procurement and custody entry points and transaction guarantees continue. |
| `GET /api/v1/insights/inbox` | Adds a route discriminator for resource request notifications. Deep links are still subject to request authorization. |

Traceability addendum: HR-01 maps to FR-I01/I08. HR-02 maps to FR-I01 and NFR-02. HR-03 maps to FR-I02–I04 and NFR-03. HR-04 maps to SUP-01 and FR-P02/P05. HR-05 maps to FR-N01 and FR-U01. The enhancement adds the HR RoleCode and EmployeeRequest priority/notes, with no new workflow tables. See the [ERD](../database/erd.md) and [original baseline](../requirements/baseline.md). AC-12 and AC-13 remain open.

Use the existing fictional review database and opt into the demo helper with `ALLOW_FICTIONAL_SEED=1` and a locally chosen `DEMO_PASSWORD`. Run `node --env-file=backend/.env scripts/seed-hr-demo.cjs` with Node 24 after migrations and the backend build. The script targets only the local `assetops_review_demo` database. The HR demo account is `hana.r@example.test`.
