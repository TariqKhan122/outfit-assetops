# Phase 04 verification

Branch is feat/phase-04-procurement. The base is 1d37af96e46447561be58a75e065ae69832c5528, verified by [Phase 03 hosted CI on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50279833279).

| Gate | Evidence |
|---|---|
| Database | Applied all five migrations to an empty PostgreSQL 19 database. Upgraded a populated Phase 03 database and verified zero Prisma schema drift. |
| Application | Formatting, lint, TypeScript checks, and production builds passed. Three unit tests passed. |
| Browser | Seven Chromium tests passed, with five profile-specific skips. The procurement workflow exercised request submission, independent review, order approval and issue, receipt posting, and a held document upload. |
| Procurement integration | Six tests passed on the final backend. Coverage includes approvals and scope, ordered quantity limits, six-then-four serialized receipts, replay, duplicate-tag rollback, quarantine, compensating reversals, vendor returns, cancellation, and private document access. |
| Regression | Five catalog and six identity integration tests passed. |
| Hosted Phase 04 CI | The authorized branch passed [hosted PostgreSQL 17 CI](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50290025574), including migrations, browser checks and all integration suites. |

The isolated HTTP suite verifies signature validation, scoped lookup and download, and the pending-scan gate. Its clean-download case uses a fictional clean-scan fixture. Live antivirus integration and retention policy approval remain deployment tasks. The pinned Prisma PostgreSQL adapter emitted a non-failing pg deprecation warning during a relation query.

The browser generated a fictional receipt screenshot under frontend/test-results.
