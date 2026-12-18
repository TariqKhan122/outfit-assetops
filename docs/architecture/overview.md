# Architecture overview

Status is approved in principle by the project owner. Implementation decisions with unresolved policy dependencies are tracked in the discovery register.

## Components and contracts

Browser → same-origin HTTPS boundary → Next.js web app and NestJS REST API → Prisma/PostgreSQL. An observable scheduler invokes the backend service layer. Private attachment storage is accessed through authorized backend operations. The storage provider and deployment venue remain open.

The web app owns responsive views, forms, accessibility, and typed contract consumption. The API owns request validation, default-deny permissions, transitions, and transaction boundaries. Use a versioned OpenAPI contract at /api/v1, searchable paginated lists, allowlisted filters and stable error codes with request IDs. Authentication, CSRF, scoped field projection, validation and conflicts are API concerns. Design browser states for failures and retries.

## ADR-001 Independent web and API applications

Use Next.js App Router, React, TypeScript and Tailwind for the client. Use NestJS modules for auth, directory, catalog, procurement, requests, inventory, custody, maintenance, reporting, notifications, audit and health. Use a single repository and independently built apps. An integrated app would simplify local orchestration but concentrate frontend and domain concerns. Separate services beyond the API would add coordination overhead to shared inventory transactions. Pin tool versions and document setup in Phase 01.

## ADR-002 Revocable sessions and scoped grants

Store hashed opaque session tokens server-side and send secure HTTP-only cookies over HTTPS. Rotate and revoke sessions, rate-limit login, apply CSRF and origin controls, and audit security events with redaction. Evaluate permissions against the scope of the relevant grant, record ownership and workflow state. Require explicit scoped delegation and prohibit self-approval. Cross-department fulfillment requires the approved department and location authorization. SSO and recovery controls follow approved platform policy.

## ADR-003 Serialized custody and consumable ledger

Use permanent normalized asset tags and one active assignment per asset. Keep condition and availability independent from custody. Keep one consumable balance per SKU/location and an immutable signed ledger. A posting services its scope, current workflow state and idempotency within one transaction with balance, asset, custody, and audit changes as applicable. Use explicit constraints, deterministic transfer lock order, snapshot versions, compensating corrections and database tests. Preserve independent PO receipt and employee fulfillment totals with source links. Phase 02 delivers the ERD and schema. Later phases extend it through reviewed migrations.

## ADR-004 Jobs, files, and deployment

Use backend jobs with a lease or equivalent single-run protection and persisted notification dedup keys. Prefer same-origin routing and a private PostgreSQL connection with least-privilege credentials. Attachments require private storage, bounded file validation, scan policy, scope enforcement and controlled lifecycle. Record failures through redacted logs, request IDs, health and job signals. Isolate development, test, staging and production. Rehearse backup restore and rollback before release. Hosting, identity integration, file storage and retention need confirmation before live use.
