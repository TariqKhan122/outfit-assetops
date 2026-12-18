# Acceptance criteria

## SRS verification scenarios

- **T01** Login, logout, inactive user and session revocation; previous session fails; invalid credentials safely handled (FR-A).
- **T02** Role/site/department/ownership access matrix including foreign ID, export and counts; no leak or mutation (FR-A/D/U/R).
- **T03** Duplicate SKU/tag, tracking type change, CSV invalid row; reject atomically (FR-C).
- **T04** Request approval -> PO -> receive 6/10 then 4/10; correct quantities and state; excess/duplicate replay rejected (FR-P).
- **T05** Two concurrent issues against quantity 1: one success, one conflict; stock never negative; persisted ledger reconciles (FR-S/I).
- **T06** Two concurrent assignment attempts for same asset; only one active custody; return inspection closes assignment; damage quarantined (FR-I/M).
- **T07** Transfer atomic and reversal linked; failed destination rolls back both legs; count stale snapshot conflict, approved variance posts once (FR-S).
- **T08** Repair ticket lifecycle, maintenance lock and retired terminal state; prohibited transitions rejected (FR-M).
- **T09** Low-stock/reminder dedup, scoped notifications, reports match lists, CSV escaping, audit redaction (FR-N/R/U).
- **T10** Full E2E purchase/receipt/assign/return plus consumable issue/count, permissions and keyboard/mobile checks.

## Supplemental acceptance criteria

- **AC-00** Compare all source IDs with baseline, matrix and test register. Review dispositions and open decisions with the owner. Record approval before Phase 01.
- **AC-04** Reject invalid directory/import rows and unauthorized commits. Reconcile physically validated opening balances to an approved posting reference. Preserve inactive employee history.
- **AC-05** Verify opaque labels render and resolve for scoped users through scan and manual search. Verify normalized keys, archived-item restrictions and calculated stock totals.
- **AC-06** Verify partial and quarantined receipts, controlled vendor returns, linked reversals, private invoice/delivery-note storage, invalid file rejection and denied downloads across scopes.
- **AC-07** Link a short employee request to procurement. Post two partial fulfillments and reconcile requested, approved, ordered, received and fulfilled amounts. Verify direct-issue reasons, permitted and denied cross-department paths, acknowledgment and offboarding.
- **AC-08** Verify location transfer of available serialized equipment, integer stock, physical count evidence, stale snapshot rejection and reversal limits. Reconcile ledger to balance.
- **AC-09** Verify maintenance intake/release with active custody, warranty and overdue work reporting, terminal retirement, and clearance gating when policy requires it.
- **AC-10** Reconcile dashboard counts to filtered details, verify current-filter export, audit redaction, and exactly one reminder per deduplication window across reruns. Verify failed runs are observable and individual/all-read actions are scoped.
- **AC-11** Run formatting, lint, typecheck, unit, isolated PostgreSQL integration, clean migrations, production build, browser E2E smoke and dependency review. Proposed 80% line coverage for core services and policy code. Review critical branch coverage.
- **AC-12** Measure p95 list and report latency against the approved workload and record environment. Verify WCAG 2.2 AA targets with automated and manual checks. Test current desktop Chrome, Edge and Firefox and the selected mobile browser matrix. Exercise every route, report, control and workflow through role-appropriate entry points and representative failure and recovery paths.
- **AC-13** Verify clean setup against the under-20-minute target after prerequisites, restore and rollback, health and observability, environment isolation, approved retention, sanitized demo, actual screenshots and evaluator walkthrough. Record deployment evidence when authorized.

## Phase lifecycle

| Phase branch | Exit evidence |
|---|---|
| 00 docs/phase-00-discovery | AC-00 and owner review of baseline, decisions, risks and architecture |
| 01 feat/phase-01-foundation | Clean install/build, pinned tools, health, design tokens and CI baseline |
| 02 feat/phase-02-data-identity | Fresh migrations, ERD, synthetic seed, identity/directory API, T01–T02, AC-04 directory |
| 03 feat/phase-03-catalog-inventory | Catalog, assets, stock overview, opening reconciliation, T03, AC-04–05 |
| 04 feat/phase-04-procurement | Requests, approval, orders, receiving, attachments, T04 and AC-06 |
| 05 feat/phase-05-custody-requests | Requests, partial fulfillment, custody, returns, T05–T06, AC-07 |
| 06 feat/phase-06-stock-control | Transfer, variance and ledger workflows, T07 and AC-08 |
| 07 feat/phase-07-maintenance | Repair, inspections and disposal, T08 and AC-09 |
| 08 feat/phase-08-insights | Reports, audit, notifications, T09 and AC-10 |
| 09 test/phase-09-hardening | T01–T10 and AC-11–12 with documented CI and defects |
| 10 release/phase-10-delivery | AC-13, complete mandatory traceability and release candidate review |

Every phase review records branch, base SHA, changed files, commit IDs, scope, migrations, actual checks, known limitations and proposed remote action. Require explicit approval for each push of the specific ref to the confirmed destination. Obtain separate authorization for PR creation, merge, release and deployment. Begin each subsequent phase from the approved integrated revision. Use Conventional Commits and maintain README, AGENTS, CONTRIBUTING, CHANGELOG, SECURITY, ADRs, ERD, OpenAPI, QA evidence, deployment guidance and evaluator walkthrough as applicable.
