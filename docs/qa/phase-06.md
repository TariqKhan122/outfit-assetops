# Phase 06 verification

The branch is `feat/phase-06-stock-control`, based on Phase 05 commit `0f2a73789382b65c754b45ae9fb5ffd4a81737a1`. [Phase 05 hosted CI passed on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50294807554).

| Gate | Evidence |
|---|---|
| FR-S02 and FR-S08 | PostgreSQL API tests verified that competing debits leave one successful posting, both locations are in scope, and an exact replay preserves the original result. A successful transfer produced two linked signed movements. |
| FR-S03 | PostgreSQL API tests verified available asset transfer, an unavailable source conflict, immutable asset history, and linked reversal with version tracking. |
| FR-S04 and FR-S05 | PostgreSQL API tests verified mandatory observations, independent review, stale snapshot rejection, linked recount, concurrent approval without duplicate adjustment, and quarantine after an approved condition variance. |
| FR-S07, T07 and AC-08 | PostgreSQL API tests verified Lahore date boundaries, scoped history and CSV, spreadsheet-safe text, reversal limits and exact balance-to-ledger agreement. |
| Regression | Five custody integration tests passed against the migrated Phase 05 fixture database. |
| Chromium desktop | Two tests passed. The stock workflow posted a transfer, recorded and independently approved a physical variance, reconciled the balance, and fetched the scoped CSV through the web API relay. The procurement workflow verified the shared item selector, receiving and document intake. |
| Migration and quality | All seven migrations applied on fresh PostgreSQL 19 databases. The Phase 06 migration upgraded a populated Phase 05 database and Prisma reported no drift. Lint, formatting and both production builds passed. |

The stock control API suite passed all four tests locally on PostgreSQL 19. The hosted workflow runs Phase 06 against PostgreSQL 17 after the branch push is authorized.

The count limit is 250 records per snapshot and CSV export is capped at 10,000 movements per download. For incorrect transfer movements, reverse the linked transfer. For receipt and issue records, use the related procurement or custody workflow.
