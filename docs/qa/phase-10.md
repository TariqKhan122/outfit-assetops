# Phase 10 delivery verification

Branch: `release/phase-10-delivery`. The verified application base is `76adba1d36c7e9a16e238277cbfeb2cca9d711c9`. The branch preserves `7b453bf`, which records that revision's hosted verification.

## Evidence

| Verification | Result |
|---|---|
| SRS and traceability | Reviewed SRS Version 1.1 and the full requirement matrix. Each row now has a disposition or phase evidence. Final sign-off remains subject to the open gates below. |
| Clean candidate setup | Node 24.24.0 and npm 11.20.0 on Windows. Initial clean checkout, two locked installs and both production builds completed in 415.1 seconds before the dependency-only fix. In a separate timed step, ten migrations and the fictional seed took 57.6 seconds on PostgreSQL 19.0. |
| Recovery | Custom-format dump, archive listing, checksum and transactional restore to an empty database took 4.5 seconds on the local fixture. Source and restore matched ten migrations, six users, two assets, 24 on-hand units and 24 net movement units. The fixture contained zero attachments. The restricted runtime login had no schema CREATE permission and no UPDATE on migration history. |
| Local rollback | The patched API artifact and the clean pre-update artifact both passed readiness and anonymous-session denial against the restored database. Stopping and switching artifacts locally took 5.7 seconds, including both checks. |
| Production-mode smoke | On the restored fixture, the Next gateway and API gave successful liveness, readiness and sign-in. The response set Secure and HttpOnly, authenticated identity resolved through the gateway, an unauthenticated request returned 401, and internal OpenAPI returned 92 paths. A fictional account password was refreshed after restore for the smoke test. |
| Screenshots | Captured and inspected two Chromium screenshots from the running local production build. Both contain fictional data. See the [evaluator walkthrough](../operations/evaluator.md). |
| Dependency review | Initial backend audit reported two high-severity entries for one advisory in Prisma's mysql2 dependency chain. Scoped the override to mysql2 3.27.0 under Prisma. Both final locked dependency audits passed with zero known vulnerabilities. [Advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9) |
| Patched backend | Clean install, Prisma schema validation and generation, production build and three unit tests passed. All ten migrations applied to an empty database. Eighteen PostgreSQL 19 integration tests passed across identity, custody and stock, including anonymous denial on every protected OpenAPI operation, linked partial fulfillment, serialized return, concurrent transfer and count snapshot membership. The pg adapter emitted its existing non-failing concurrent-query deprecation warning. |
| Documentation and formatting | Checked 135 local links across ten documents. Prettier passed for the workflow and changed package files. Git whitespace checks passed. |
| PostgreSQL 17 and regression | The Phase 09 application SHA passed mandatory PostgreSQL 17 hosted CI, isolated application regression, browser and dependency checks. Phase 10 hosted CI applies to its own candidate SHA and remains pending push approval. [Phase 09 hosted run](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50805266658) |
| AC-12 load and UI | Latest unchanged Phase 09 workload used 100 clients and returned p95 of 434 ms asset register, 276 ms stock balances, 750 ms movement report and 1,683 ms dashboard. Desktop browser, emulated Android/iOS, automated axe and 320 CSS-pixel reflow evidence is in the [Phase 09 report](phase-09.md). |

## Open release gates

- **AC-12 remains open.** Physical Android and iPhone, TalkBack, VoiceOver and desktop NVDA require a participant and an authorized test environment. Follow the [manual checks](../operations/manual-acceptance.md).
- **AC-13 remains open.** Local restore, artifact switchback and production-mode application checks succeeded. Live scanner coverage including attachment recovery, Linux/nginx/TLS validation, image builds, staging migration, scheduled backup alerts and hosted rollback need the target infrastructure. Docker and a Linux runtime were unavailable here. The workflow builds candidate images on the Phase 10 branch after push approval. The sponsor still needs to approve hosting, retention, service targets and the cutover procedure.
- The complete company/evaluator demonstration and business sign-offs are pending. Use the [release checklist](../operations/release-checklist.md). Phase 00 design decisions remain recorded in the [decision register](../discovery/decision-log.md).
- The separate local backend/.env.example edit changes the database URL and includes a credential component. Its contents remain outside this delivery. Keep machine-specific URL settings in the ignored backend/.env, or inject them through the runtime secret configuration.

The candidate is suitable for local review. Production readiness depends on closing these gates and reviewing hosted results for the candidate.
