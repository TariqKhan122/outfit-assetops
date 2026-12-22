# API reference

Run an isolated API instance and retrieve the generated OpenAPI JSON from `GET /api/v1/docs-json` on the API listener. The production nginx template keeps that route private. The generated document covers route structure and security metadata. Use the phase contracts below for payload rules, state transitions, permissions and failure handling.

- [Health, identity, user grants and directory](phase-02.md)
- [Catalog, serialized assets and inventory](phase-03.md)
- [Procurement, receiving and attachments](phase-04.md)
- [Employee requests, custody, fulfillment and returns](phase-05.md)
- [Transfers, stock counts and reconciliation](phase-06.md)
- [Maintenance, inspections and retirement](phase-07.md)
- [Analytics, exports, notifications and audit](phase-08.md)

Send browser requests through the application origin. Authentication uses the server-managed session cookie and state-changing calls are origin-checked. Keep session cookies and one-time codes out of examples and logs. Preserve the API request ID when reporting failures. See the [authorization model](../security/permissions.md) and [ERD](../database/erd.md).
