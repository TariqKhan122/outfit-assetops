# Phase 08 verification

Branch `feat/phase-08-insights` starts from Phase 07 commit `d54bc153a7a10e7eb1864ee52b30cf10d77703b6`. [Phase 07 hosted CI passed on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50745389205).

| Gate | Local evidence |
|---|---|
| FR-R01 and FR-R02 | One PostgreSQL API test reconciled every manager dashboard metric to its drill-down and covered role-scoped rows, facets, and owner-only custody. |
| FR-R03, FR-R04 and FR-U01/FR-U02 | API tests exercised office-local dates, signed vendor-return values, separate PKR and USD totals, CSV formula escaping, location-only price masking, audit export and correlation, and exclusion of raw sensitive audit text. |
| FR-N01 and FR-N02 | API tests covered concurrent scheduler attempts, daily deduplication, low-stock recovery and recurrence, approval, overdue return, service and order reminders, isolated single and all-read actions, and an observable failed run followed by recovery. |
| Chromium desktop | One browser scenario passed from dashboard drill-down to filtered inventory CSV download and the notification inbox. |
| Regressions | Six identity and four maintenance integration tests passed. |
| Quality | Lint, formatting, backend compilation and the frontend production build passed. |
| Migration | All nine migrations applied to fresh PostgreSQL 19 databases. Upgrading a populated Phase 07 fixture database produced no Prisma schema drift. |

The Phase 08 integration suite passed 4 of 4 tests locally. The first [hosted PostgreSQL 17 run](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50748509666) applied migrations and passed the browser, identity, catalog and procurement checks. Custody stopped in fixture setup with HTTP 429 when successive suites shared a database and exhausted the login throttle. The remaining suites were skipped.

The workflow now migrates a separate test database for each backend suite so login attempts cannot accumulate across suites. The application throttle is unchanged. All 34 tests across the seven backend suites passed locally using fresh, separate PostgreSQL 19 databases. Phase 08 closed at `91baef867b1104e83fe03cb80882778f8e88724e` after [all corrected hosted checks passed on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50749502011).

Operational reports and audit exports are capped at 10,000 rows. Reminder timing is configurable and low-stock detection is sampled at the configured interval. Preventive maintenance cadence, email delivery and retention remain stakeholder decisions.
