# Phase 00 risk register

Likelihood and impact use Low, Medium or High. Ratings are planning judgments. The project owner must assign named owners before the relevant gate.

| Risk | Likelihood / impact | Mitigation and closure evidence | Proposed owner |
|---|---|---|---|
| R01 Baseline differs from actual operating workflows | Medium / High | Walk through receiving, handover, offboarding and variance scenarios with pilot staff and record decisions. | Sponsor |
| R02 Unreliable opening data | High / High | Preview and validate imports, reconcile physical stock/custody, approve opening reference and amounts before posting. | Inventory lead |
| R03 Scope leakage through multi-role grants, search or exports | Medium / High | Scope each grant independently, apply field masking, verify cross-scope IDs, totals and exports. | Engineering |
| R04 Concurrent postings overdraw stock or double-assign assets | Medium / High | Transactions, database constraints, atomic updates, idempotency and real PostgreSQL race tests. | Engineering |
| R05 Missing alternates delay approvals | Medium / Medium | Map thresholds, delegated scope and escalation before workflow UAT. | Sponsor |
| R06 Receipt, linked demand and fulfillment diverge | Medium / High | Separate quantities and transitions, reconcile PO and request independently and test partial receipts and fulfillment. | Procurement |
| R07 Attachments expose confidential evidence | Medium / High | Private storage, scoped retrieval, allowlists, scanning, retention decision and denied-access checks before rollout. | Platform owner |
| R08 Restore and availability expectations exceed platform capacity | Medium / High | Approve venue and budget, isolate environments, rehearse restore and rollback, record observed results. | Platform owner |
| R09 Users bypass workflows under time pressure | Medium / Medium | Pilot with representative users, test task completion and accommodate audited direct issue. | Inventory lead |
| R10 Unauthorized public disclosure or publication | Medium / High | Private repository, fictional samples, check staged diff and remotes, enforce separate action approvals. | Project owner |
| R11 Reminder failures or duplicate delivery | Medium / Medium | Deduplication, retry-safe jobs, observable execution and delivery isolation. | Engineering |
| R12 Audit and export retention is undefined | Medium / High | Agree record lifetimes, field handling, retention authority and disposal evidence before real-data onboarding. | Sponsor |
