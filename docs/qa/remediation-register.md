# Consolidated QA remediation register

Baseline 53626a2 on main. Sources are the Claude QA Audit Report (pages 2?3 and 10?12) and independent QA HTML (sections 14?15). The original reports remain outside Git. Status is local as of 2026-12-23.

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
| BUG-08 | Section 15 | Employee stock navigation | Disputed. Menu filtering exists. Runtime report unconfirmed. |
| BUG-09 | QA-09 | Missing-page navigation | Open. No custom fallback found. Exact rendering unconfirmed. |
| BUG-10 | QA-08 | Access page heading order | Open. Source supports finding. Browser result unconfirmed independently. |
| SRS-01 | QA-01 | Public repository | Owner requests public visibility. Company authorization pending. No visibility change. On written confirmation, update Q19 in the discovery decision log with approver, date and evidence reference. Until then retain the original decision history. Use fictional fixtures only. Exclude employee records, secrets, credentials and confidential material from publication. |
| SRS-02 | QA-06 | Approval audit summaries | Open. Preserve redaction while improving structured evidence. |
| SRS-03 | Section 15 | Administrator stock authority | Policy reconciliation pending. Current permissions explicitly allow some stock actions. |
| SRS-04 | QA-10 | Repository templates | Open. Local templates missing. |
| SRS-05 | QA-07 | API error documentation | Open. Incomplete response descriptions. |
| SRS-06 | Section 15 | Per-service coverage | Reported gaps unconfirmed independently. No coverage rerun. |

## QA-02 validation evidence

Started from main at `eedb3b8aba172a53cdad6fd78e1d12d7cfc11d15`. The three policy questions above remain open under the [requirements baseline](../requirements/baseline.md) and [catalog API contract](../api/phase-03.md). No new business restrictions were applied.

Four targeted integration cases passed with disposable PostgreSQL 18 fixtures and a closed loopback port for connection refusal. They cover rejected category writes and vendor edits, multiline notes, normal catalog and location behavior, login and session outage responses, and healthy session and readiness checks. Other outage modes were not individually reproduced. The filter retains generic errors for unrelated failures.

## Security phase evidence

A disposable PostgreSQL 18 cluster used the project migrations and synthetic fixtures. Baseline checks reproduced unauthorized picker success and throttling during valid sign-ins. The baseline run hit overlapping limits, so it did not independently isolate the exact 41st attempt or the separate ten-failure sequence. Post-fix tests isolate those cases.

Eight targeted backend cases passed across the final checks. They cover picker access and totals, concurrent handover and department denial, 41 successful logins, valid login after ten failures, trusted address parsing, concurrent recovery and spray limits, CSRF and logout, and token and password workflows. Two initial test windows expired due to runner and database clock disagreement. Those fixtures now use database time and both cases passed on rerun. Three isolated relay checks passed with a stub upstream (disabled, valid single address, rejected chain).

See [permissions](../security/permissions.md) for thresholds and trusted ingress prerequisites. Real ingress, deployment acceptance and manual gates AC-12 and AC-13 remain pending. No broader audit or production verification was performed.
