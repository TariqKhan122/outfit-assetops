# ADR-009 Employee fulfillment, custody and returns

Use the employee's active directory department for new applications. A manager with departmental scope and a different account reviews the request. Do not allocate a reservation when a request is approved. Inventory still validates availability in the handover transaction.

Fulfillment records link the employee, approved request line when applicable, and either a signed stock movement or an asset assignment. The write requires a single inventory grant covering the department and source location, and records the issuer's department when known. An advisory lock protects operation-key replay. The request lock and database guard bound fulfilled quantity, a conditional balance debit guards against negative stock, and the asset state change and partial unique assignment index prevent double custody. Audit and ledger changes commit with the handover.

Procurement handoffs preserve the source employee request line. Count already covered supply and local available stock before creating a linked purchase request. Ordered and received totals use the purchasing records, and only actual handovers reduce pending fulfillment. Cancelling employee demand never changes a committed purchasing record.

Assignments retain their original location and department. An employee can acknowledge custody without changing the issued asset or its issuer. Physical returns record an inspection and restock good equipment or quarantine damaged equipment. Independent managers authorize loss or damage exceptions and unused consumable returns. A consumable return credits its original balance through a positive movement linked to the original issue. The asset registry and prior custody remain available for audit.

Archived employees retain all custody history. Outstanding assets appear in the offboarding view until intake or authorized disposition. Inventory staff can escalate overdue and offboarding custody to scoped managers in the application. Manual escalation is implemented in this phase. Scheduled reminders and the notification inbox belong to Phase 08.
