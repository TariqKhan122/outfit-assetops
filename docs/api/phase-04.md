# Procurement and receiving API

All routes below use the /api/v1/procurement prefix, the existing server-managed session, and same-origin controls. The API uses item, department, order, receipt, and location UUIDs. Dates without times use YYYY-MM-DD. Monetary amounts are decimal strings with up to four fractional digits. Lists accept page and pageSize and return items, total, page, and pageSize. OpenAPI is available at /api/v1/docs-json.

| Route | Request and result |
|---|---|
| GET /departments, GET /destinations?departmentId={id} | Scope-aware department capabilities and order destination options. |
| GET /requests, GET /requests/{id} | Scoped request history, approved lines and available demand. Filter the list by q, status, and departmentId. |
| POST /requests, PATCH /requests/{id} | Save a draft. Supply departmentId, desiredOn, reason, and lines with itemId, quantity, and optional estimate. A new draft can reference a rejected request with revisionOfId. |
| POST /requests/{id}/submit | Submit the requester's own eligible draft. |
| POST /requests/{id}/review | Supply decision APPROVED or REJECTED and reason. An independent manager records the decision. |
| GET /orders, GET /orders/{id}, GET /orders/export | Read orders, receipts and quantities. Filter by q, status, open=true, and overdue=true. Export uses the same scope and limits files to 5,000 matching orders. |
| POST /orders | Supply departmentId, vendorId, reference, expectedOn, optional currency and notes, and lines with itemId, destinationId, quantity, optional unitCost and tax, and requestLineId for sourced demand. Direct or revised orders need exceptionReason. A revised order links the previous order via revisionOfId. |
| POST /orders/{id}/actions | Supply action APPROVE, ISSUE, or CANCEL and reason. Approval and cancellation require an independent manager. Procurement issues approved orders internally. |
| POST /orders/{id}/receipts | Supply operationKey, reference, locationId, receivedOn and lines with orderLineId, accepted, quarantined, rejected, condition and optional discrepancyReason. Accepted and quarantined serialized units require tags containing tag and optional serialNumber and warrantyEndsAt. Accepted asset tags precede quarantined tags in each row. |
| GET /receipts/{id}, GET /receipts/{id}/export | Scoped receipt detail, original and remaining quantities, assets, corrections, and CSV export. |
| POST /receipts/{id}/corrections | Supply operationKey, reference, kind REVERSAL or VENDOR_RETURN, reason and lines with receiptLineId and quantities by disposition. Include the corresponding assetIds for serialized goods. |
| GET /attachments | Scope-aware metadata for one orderId or receiptId. Payload bytes and digests are omitted. |
| POST /attachments | Multipart fields are orderId or receiptId, purpose INVOICE or DELIVERY_NOTE, and one file. PDF, PNG and JPEG are allowed up to 5 MiB. |
| POST /attachments/{id}/rescan | Retry scanning with the document write permission. |
| GET /attachments/{id}/download | Safe, unexpired file returned as a scoped download. Unscanned and rejected files are held. |

Identical receipt and correction retries with their original operation key, actor and payload return the same transaction ID. Key reuse with different inputs is a conflict. A destination-specific inventory grant can see only the relevant order lines and receipts. Missing and invisible objects are non-disclosing 404 responses. CSV outputs use spreadsheet formula protection and the configured site calendar determines overdue status.
