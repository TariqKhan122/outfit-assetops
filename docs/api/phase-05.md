# Employee requests and custody API

Routes are relative to /api/v1/custody and use the existing server session and exact-origin controls. Lists use page and pageSize. UUIDs identify employees, request lines, items, assets and locations. Due and desired dates use YYYY-MM-DD.

| Route | Contract |
|---|---|
| GET /requests, GET /requests/{id} | Scoped requests, decisions, requested/approved/fulfilled/pending/cancelled quantities, and linked purchasing quantities. Filter with q and status. |
| POST /requests, PATCH /requests/{id} | Save the employee's own draft with reason, desiredOn, and lines containing itemId and quantity. Department is taken from the employee record. |
| POST /requests/{id}/actions | SUBMIT, APPROVE, REJECT, or CANCEL. Review requires reason. Optional approval lines contain lineId and approved quantity. Cancelling an open remainder preserves issued items and purchasing records. |
| POST /requests/{id}/fulfill | Supply operationKey, lineId, locationId, quantity, and handover reason. Serialized issues require assetId and accept optional dueOn. |
| POST /requests/{id}/procure | Supply lineId, locationId, shortage quantity and reason. Creates a submitted procurement request linked to the uncovered employee demand. |
| GET /employees, GET /locations?departmentId={id} | Minimal eligible employee and location choices for scoped staff. |
| POST /direct-issue | Supply operationKey, employeeId, itemId, locationId, quantity and reason. Serialized issues require assetId and accept optional dueOn. |
| GET /consumables | Scoped issued consumables, posted return totals and return eligibility. |
| GET /assignments | Scope-aware custody list with q and view (ACTIVE, HISTORY, OVERDUE or OFFBOARDING). Includes acknowledgment, issue snapshots and inspection evidence. |
| POST /assignments/{id}/acknowledge | Recipient acknowledgment. Repeated acknowledgment returns the original timestamp. |
| POST /assignments/{id}/escalate | Scoped inventory action with reason for an overdue or offboarding assignment. Records and deduplicates an in-app escalation. |
| GET /cases | Scope-aware cases, optionally filtered by status. |
| POST /cases | Supply kind ASSET_RETURN, CONSUMABLE_RETURN, LOSS or DAMAGE and reason. Supply assignmentId for equipment, or fulfillmentId, quantity and unused=true for consumables. |
| POST /cases/{id}/resolve | COMPLETE or REJECT with a resolution note. Physical equipment intake requires locationId and condition. Consumable approval requires unusedConfirmed=true. |

An operation key can replay the same handover for the same actor and input. Changes to the payload under the same key are rejected. An identical completed case resolution by the original reviewer returns the recorded outcome without a second movement. Partial approvals and partial fulfillment preserve the original request and approval history. Ordering or receiving linked stock does not automatically issue it to the employee.
