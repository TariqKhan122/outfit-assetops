# Employee resource requests and HR approval

## Existing coverage and extension

The original SRS, especially FR-I01–I08, FR-P02/P05, FR-N01, FR-U01 and SUP-01, already defines an employee request, independent review, partial issue, serialized custody, consumable ledger posting, acknowledgment, and shortage-to-procurement flow. Prisma already relates request lines to fulfillment and purchasing records. The enhancement added priority and notes, pre-decision stock visibility, request queues, and notifications for request lifecycle and linked receipts. This enhancement uses those existing records and transactions.

## Proposed pilot operating policy

HR Officer is the display name of the original MANAGER role. The original approved SRS, scope rules, independent approvals and decision register continue to apply.

- An independent scoped HR Officer can decide a request. The applicant and creator cannot self-approve, including holders of multiple roles. Reasons are mandatory. Scoped Inventory staff post handovers and initiate linked shortages.
- Existing independent HR Officer procurement approval, procurement order authority, and inventory receipt and return-inspection responsibilities still apply. A localized stock check is informational. Transactional stock and request guards decide whether a posting can proceed.
- Confirm department scopes, escalation thresholds, priority expectations, and personal-information retention before production.

## Stories and acceptance

| ID | Story | Acceptance |
| --- | --- | --- |
| HR-01 | As an employee, I can request equipment or consumables with quantities, reasons, priority, notes, and desired date. | Old rows default to Standard. Drafts are editable by the employee. Activity, decisions, order quantities, and handovers remain traceable. |
| HR-02 | As a scoped HR Officer, I can review a request and check live stock before deciding. | The shared Requests & custody workspace uses the original MANAGER grant checks. Scope checks deny different departments/sites. Review requires a reason and an independent applicant. The request returns approved, rejected, or remaining quantities. |
| HR-03 | As scoped Inventory staff, I can use existing assignment and issue operations. | Valid serialized stock can be assigned once. A consumable can be partially issued. A second or conflicting post cannot exceed current stock or approved quantity. Employees acknowledge their own serialized handovers. |
| HR-04 | As scoped Inventory staff, I can send uncovered demand to purchasing and return to open requests after a receipt. | Linked requests use existing procurement approval, buying, and receiving. Accepted receipts notify scoped Inventory staff. The receipt queue includes an open request only when the same line has fulfillment remaining and at least one positive net accepted receipt after corrections. Live availability governs the next action. |
| HR-05 | As an employee or scoped reviewer or Inventory officer, I receive relevant notifications and can revisit the underlying request. | Employee decisions and handovers are owner-only. Submitted requests notify eligible HR Officers and linked receipts notify eligible Inventory staff. Audit events remain in the existing audit service. |

```mermaid
flowchart LR
    Employee["Employee submits resource request"] --> Review["Independent HR Officer approval"]
    Review -->|Reject with reason| Closed["Employee notified"]
    Review -->|Approve quantities| Stock["Check scoped storage location"]
    Stock -->|Available or partial| Issue["Post issue or assignment"]
    Issue -->|Serialized| Acknowledge["Employee acknowledges custody"]
    Stock -->|Uncovered shortage| Purchase["Create linked purchase request"]
    Purchase --> Approval["Existing independent purchasing approval"]
    Approval --> Receiving["Inventory posts accepted receipt"]
    Receiving --> Queue["Notify Inventory and surface open request"]
    Queue --> Stock
```

## API and traceability

| Contract | Behavior |
| --- | --- |
| `GET /api/v1/custody/requests` | Supports priority and the FULFILL, PROCUREMENT, and RECEIVED queue filters. RECEIVED requires a still-unfulfilled line with positive net accepted receipts after reversals or returns. It represents receipt history rather than reserved stock. |
| `POST /api/v1/custody/requests` and draft PATCH | Accept `priority` (STANDARD, HIGH, URGENT) and optional `notes` up to 1,000 characters. Existing clients may omit both. |
| `GET /api/v1/custody/requests/:id/availability` | Requires request visibility and scoped location authority. Provide `lineId` and `locationId`. Returns the current serviceable or consumable count and paginated serialized choices when authorized to fulfill an approved request. |
| Existing actions, fulfill and procure endpoints | Retain original MANAGER review and INVENTORY request-bound permission checks. Existing procurement and custody entry points and transaction guarantees continue. |
| `GET /api/v1/insights/inbox` | Adds a route discriminator for resource request notifications. Deep links are still subject to request authorization. |

Traceability addendum: HR-01 maps to FR-I01/I08. HR-02 maps to FR-I01 and NFR-02. HR-03 maps to FR-I02–I04 and NFR-03. HR-04 maps to SUP-01 and FR-P02/P05. HR-05 maps to FR-N01 and FR-U01. The enhancement retains EmployeeRequest priority/notes, with no new workflow tables. See the [ERD](../database/erd.md) and [original baseline](../requirements/baseline.md). AC-12 and AC-13 remain open.

## Role consolidation and existing data

The redundant desk and its overview endpoint are retired. The API rejects legacy desk selectors and assignments of the separate HR role. Stored HR grants are ignored by session authorization and retained as historical data. Accounts, credentials, workflow records and notifications are retained. No migration, grant rewrite or company database change is required to enforce this in the updated application.

The fictional `mira.s@example.test` account retains MANAGER access and displays HR Officer. An account such as `hana.r@example.test` with only the retired HR grant has no HR authority. Existing unrelated active grants are evaluated normally.
