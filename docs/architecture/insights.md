# Insights, reminders, and audit

The API uses the same PostgreSQL report relations, record scope and filters for dashboard counts, drill-downs and CSV exports. Inventory and ledger quantities stay in their item units. A dashboard count measures serialized units, assignment records, low-stock SKU and location pairs, pending records, or distinct open order IDs as labeled. Available equipment is in stock, serviceable, at an active location, and outside custody. An overdue assignment is active with a due date before its office's current date. Maintenance backlog comprises open, triaged and in-progress tickets.

Orders are open when issued or partially received and at least one line has ordered units remaining after net accepted units and cancellation. Net ordered value uses ordered less cancelled quantity at the recorded unit price. Posted receipt value uses accepted quantities and signed corrections dated when posted. Both exclude tax and missing prices, and aggregate independently by currency. Location-only receiving access hides unit prices and totals. No inventory valuation method is assumed.

Report and audit CSV deliveries are scoped and bounded to 10,000 rows. CSV serialization escapes spreadsheet formula prefixes. Report usage records the actor and validated filters and excludes contents. Audit writes share the HTTP request ID across transactions. New audit writes redact sensitive keys and reason text, while auditor responses project known evidence fields from historical rows. Detailed operational reasons remain in their authorized workflows.

## Reminder behavior

The running API polls every minute for each active office. A PostgreSQL advisory lock serializes a site's work and a durable site/bucket key prevents repeated successful processing. A failed transaction writes a safe failure code and can retry within the bucket. Admins can inspect failures from the workspace and the application emits a structured error message with office and time. In-app notifications are keyed by recipient, type, resource, and office-local day or low-stock episode. A low-stock episode starts when the next scan first finds a pair at or below its threshold and ends when a later scan observes recovery. A fluctuation entirely between scans produces no reminder.

Inventory officers receive low stock, independent managers receive approval reminders, employees and scoped operational staff receive overdue returns, IT receives upcoming service, and procurement receives overdue orders. Daily recipients are recalculated from current grants. The inbox rechecks grants before listing or marking reminders. Email delivery and record retention require stakeholder approval.

| Setting | Pilot default |
|---|---|
| `REMINDERS_ENABLED` | `1` |
| `REMINDER_INTERVAL_MINUTES` | `15` |
| `REMINDER_OFFICE_HOUR` | `9`, in the office's configured timezone |
| `REMINDER_SERVICE_LEAD_DAYS` | `7` |

The service lead time does not establish the preventive maintenance cadence. IT and the sponsor still own that policy.
