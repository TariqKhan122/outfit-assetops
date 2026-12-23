# Consolidated QA remediation register

Initial baseline 53626a2 on main. QA-03 started from cc435c9. Sources are the Claude QA Audit Report (pages 2?3 and 10?12) and independent QA HTML (sections 14?15). The original reports remain outside Git. Status is local as of 2026-12-23.

| Claude | Independent | Finding | Disposition |
| --- | --- | --- | --- |
| BUG-01 | QA-02 | Custody recipient disclosure | Fixed locally. Previously an employee received HTTP 200. The API now rejects absent inventory scope, explicitly allows global administrator reads, and matches every restriction within one inventory grant for rows and totals. Direct issue checks the recipient and source together. |
| BUG-02 | QA-03 | Shared sign-in quota | Fixed locally. A relay peer represented many clients and every success consumed quota. Successful transactions refund reservations. Single-address forwarding is opt-in with exact peer trust. Live ingress validation pending. |
| BUG-03 | QA-04 | Account denial after repeated failures | Fixed locally. The previous account ceiling rejected credentials before verification. Database-backed recovery slots pace further attempts across account, source and pair dimensions. Sustained traffic can still compete for slots. |
| BUG-04 | QA-05 | Control characters in catalog input | Fixed locally in QA-02. Reproduced HTTP 500 for an embedded NUL. Shared text validation now rejects unsupported control characters with 400 before persistence. Tabs and line breaks remain available for multiline text. |
| BUG-05 | Section 15 | Database outage status | Fixed locally in QA-02. Connection refusal produced 500 on session lookup through raw pg. Prisma login already returned 503. Both now return sanitized 503 responses for this outage. |
| BUG-06 | Section 15 | Duplicate category names | Decision pending. FR-C01 specifies normalized SKU uniqueness. Category codes are unique. It does not clearly require unique category names. Confirm whether differently coded categories may share names and how case, whitespace and archived names should count. |
| BUG-07 | Section 15 | Past requested dates | Decision pending. FR-P01 requires a valid desired date without a past-date prohibition. Confirm whether to allow, warn or block at draft or submission, including the site time zone. |
| Vendor phone observation | Additional validation | Contact format | Decision pending. FR-C02 and the Phase 03 API allow an optional contact phone. The existing 40-character limit remains. Confirm supported numbering plans, extensions and formatting before requiring a pattern. |
| BUG-08 | Section 15 | Employee stock navigation | No defect reproduced in QA-04. An employee-only session showed no Stock control link in the sidebar or dashboard at desktop and mobile widths. The administrator link remained available. No navigation change. |
| BUG-09 | QA-09 | Missing-page navigation | Fixed in QA-04. The branded HTTP 404 includes a keyboard-accessible recovery link to the session-aware home route. |
| BUG-10 | QA-08 | Access page heading order | Fixed in QA-04. The invitation form and grant editor use level-two headings beneath User access. |
| SRS-01 | QA-01 | Public repository | Owner requests public visibility. Company authorization pending. No visibility change. On written confirmation, update Q19 in the discovery decision log with approver, date and evidence reference. Until then retain the original decision history. Use fictional fixtures only. Exclude employee records, secrets, credentials and confidential material from publication. |
| SRS-02 | QA-06 | Approval audit summaries | Corrected locally. [Decision summaries](#qa-03-decision-evidence) preserve state and source references without publishing narratives. |
| SRS-03 | Section 15 | Administrator stock authority | [Reconciled against page 12](../security/permissions.md#administrator-reconciliation-pending-srs-03). Stakeholder approval pending for stock write exceptions and global reads. No access changes. |
| SRS-04 | QA-10 | Repository templates | Added local pull request, bug report, and feature request templates in QA-04. |
| SRS-05 | QA-07 | API error documentation | Corrected locally. [API contract](../api/phase-02.md#generated-contract-qa-03) documents all 111 operations with status-specific responses and correlation headers. |
| SRS-06 | Section 15 | Per-service coverage | QA-05 targeted dashboard failure recovery. Existing QA-01 and hosted main evidence cover the scoped custody picker, shared-client login capacity and dashboard report parity. Current per-service percentages remain unmeasured. |
| Performance | Section 11 | Dashboard errors under concurrent load | The attached report recorded 28 errors in 300 calls at 4,011 ms p95. QA-05 did not reproduce them. Local targets passed, and the original failure cause and pilot capacity remain unverified. |

## QA-05 performance and acceptance evidence

Started from verified main `afa22f7af8fa0eeb5f0cba99c912c2892da6e265`. The backend build passed and all 12 migrations applied to a fresh, disposable loopback PostgreSQL cluster. The unchanged [benchmark](../../backend/src/test/performance.ts) ran once on Windows build 26100 with Node 26.13.0, PostgreSQL 19.0, four logical CPUs and 16 GiB RAM. It used 10,000 fictional assets and 50,000 movements, with 100 authenticated clients and 300 timed requests per route after warm-up.

| Route | p95 | Target | Errors |
| --- | ---: | ---: | ---: |
| Serialized register | 317 ms | <500 ms | 0 |
| Stock balances | 244 ms | <500 ms | 0 |
| Bounded movement report | 928 ms | <2,000 ms | 0 |
| Dashboard | 1,813 ms | <2,000 ms | 0 |

The dashboard met the local threshold with 187 ms of headroom. Because the prior environment and failure cause were unverified here, this run establishes local performance for the tested workload only. No application or security change was justified.

A targeted Chromium check injected a single dashboard HTTP 503 through a fictional API fixture. The error appeared with an alert role, the KPI stayed hidden, and activating Retry dashboard with Enter cleared the alert and restored the KPI on the next response. This verifies client recovery for that failure, independently of the load benchmark.

- **AC-12 open.** Local API targets passed for the listed endpoints. Pilot infrastructure performance, physical Android and iPhone checks, and manual NVDA, TalkBack and VoiceOver verification remain outstanding.
- **AC-13 open.** Earlier local restore and rollback evidence is retained. Authorized staging deployment and migration, ingress/TLS, scanner and attachment recovery, backup alerts, rollback and observability still require infrastructure evidence. Hosting, retention, service targets and cutover require owner approval.
- **Coverage and policy.** Current per-service branch percentages, all role/device permutations and live scanner recovery were not measured in QA-05. Existing evidence remains linked in the register. Duplicate category names, past requested dates, vendor contact formatting, administrator stock authority and public repository authorization remain stakeholder decisions.

## QA-04 accessibility evidence

Targeted Playwright checks on local Chromium with stubbed fictional API responses passed at desktop and emulated Pixel 7 sizes for the HTTP 404, skip-link focus, recovery to sign-in, and employee-only stock navigation. The 404 produced no axe violations on either viewport. The desktop administrator check verified both level-two headings, passed the axe heading-order rule, and confirmed the Stock control link. Targeted ESLint and Prettier checks passed. Physical-device and manual screen-reader acceptance remain open under AC-12. AC-13 remains open.

## QA-03 decision evidence

New decision summaries use server-derived `previousState`, `newState` and allowlisted `reasonCode` fields. Codes classify the workflow outcome. They do not infer a business rationale from personal comments. Where there is a decision record, `decisionId` references the source below. Submission, cancellation or issue without a separate decision retains the audit entity reference.

| Decision | Source of the reference |
|---|---|
| Purchase and employee request reviews, purchase order approval or cancellation | Approval created in the same transaction |
| Opening review, count review or required recount, custody case disposition | Reviewed batch, count or case |
| Receipt reversal or vendor return | Receipt correction, with the order states captured under the order lock |
| Retirement clearance and final review | Retirement request, including clearance while the request remains pending |

Review narratives remain subject to the source workflow's authorization. A reference does not grant access. JSON and CSV use the same scoped redaction and validate decision fields. The existing append-only trigger, actor, resource, timestamp and correlation remain in place. No historical updates or schema changes were made.

Twelve distinct targeted cases passed on isolated PostgreSQL 18 databases. Identity and OpenAPI (2), procurement (3), custody (2), audit export (1), catalog and opening (2), stock count (1) and retirement (1). The audit export fixture initially failed its office-date filter on the local default server time zone. It passed unchanged with UTC on the disposable server. Contract checks covered 111 operations, including JSON, downloads, empty responses and error references. This was not a live replay of every operation.

## QA-02 validation evidence

Started from main at `eedb3b8aba172a53cdad6fd78e1d12d7cfc11d15`. The three policy questions above remain open under the [requirements baseline](../requirements/baseline.md) and [catalog API contract](../api/phase-03.md). No new business restrictions were applied.

Four targeted integration cases passed with disposable PostgreSQL 18 fixtures and a closed loopback port for connection refusal. They cover rejected category writes and vendor edits, multiline notes, normal catalog and location behavior, login and session outage responses, and healthy session and readiness checks. Other outage modes were not individually reproduced. The filter retains generic errors for unrelated failures.

## Security phase evidence

A disposable PostgreSQL 18 cluster used the project migrations and synthetic fixtures. Baseline checks reproduced unauthorized picker success and throttling during valid sign-ins. The baseline run hit overlapping limits, so it did not independently isolate the exact 41st attempt or the separate ten-failure sequence. Post-fix tests isolate those cases.

Eight targeted backend cases passed across the final checks. They cover picker access and totals, concurrent handover and department denial, 41 successful logins, valid login after ten failures, trusted address parsing, concurrent recovery and spray limits, CSRF and logout, and token and password workflows. Two initial test windows expired due to runner and database clock disagreement. Those fixtures now use database time and both cases passed on rerun. Three isolated relay checks passed with a stub upstream (disabled, valid single address, rejected chain).

See [permissions](../security/permissions.md) for thresholds and trusted ingress prerequisites. Real ingress, deployment acceptance and manual gates AC-12 and AC-13 remain pending. No broader audit or production verification was performed.
