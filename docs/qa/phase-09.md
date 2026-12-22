# Phase 09 hardening evidence

Branch `test/phase-09-hardening` starts from Phase 08 commit `91baef867b1104e83fe03cb80882778f8e88724e`. [Phase 08 passed all hosted PostgreSQL 17 checks](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50749502011).

## Functional and security evidence

| Gate | Test evidence |
|---|---|
| T01 and T02 | Identity verifies session revocation, access reset, request origin, site and department isolation, and the login throttle. An additional test checks every protected OpenAPI operation without a session. |
| T03 and T04 | Catalog verifies normalized records and atomic import. Procurement exercises independent approval, receipts of six and four, duplicate-tag rollback, document quarantine, and scope restrictions. |
| T05 through T08 | Custody, stock, and maintenance exercise competing writes, paired transfer and reversal, count staleness, historical custody, inspected release and terminal retirement. The new count regression verifies equipment entering the scope invalidates a snapshot even when previously recorded rows did not change. |
| T09 | Insights verifies role and ownership scope, report-to-dashboard parity, CSV formula protection, audit redaction, reminders and deduplication. |
| T10 | The linked consumable shortage journey continues through count approval and ledger reconciliation. The serialized journey connects an independently approved purchase order and tagged receipt to issue, acknowledgment, physical return, and asset history. Browser scenarios cover the operational interfaces. |

All 37 tests across seven integration suites passed on separate PostgreSQL 19 databases. The production build and strict TypeScript compilation passed using Node 24.24.0 and npm 11.20.0 following a clean lockfile install. All nine migrations applied to fresh databases. Advisory review of the backend and frontend lockfiles found zero npm advisories. The application keeps its existing session, authorization, and request-rate controls.

The web response now sets frame, content-type, referrer, and restricted CSP directives. The CSP governs frames, objects, base URLs and form targets. [Next.js response headers](https://nextjs.org/docs/app/api-reference/config/next-config-js/headers)

V8 coverage collected across the seven suites before the read-query tuning was 90.52% lines, 73.90% branches, and 92.60% functions for compiled backend module code. These figures exclude the frontend. The critical concurrency, rollback, and scope branches have dedicated integration scenarios.

## Browser and accessibility evidence

The Chromium desktop and Pixel 7 profiles passed the applicable functional cases, including the seven authenticated workspaces. Branded Chrome 159.0.8154.108, Edge 159.0.4402.72, Firefox 162.0.1, and emulated iPhone 15 on WebKit 27.2 passed the workspace compatibility scenario. Desktop and Pixel Chromium had zero axe violations in the fourteen scanned workspace states. The checks exercise page titles, document reflow at the configured widths, keyboard navigation, and skip-link activation. Mobile WebKit uses explicit focus to exercise activation because its default Tab order omits ordinary links. The matrix covers selected workflow states and emulated devices. Physical-device, screen-reader, and exhaustive interactive-state audits remain unverified. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

The initial desktop and Pixel run reported 13 passing cases and nine profile-specific skips. The local runner stalled when switching to the remaining profiles and was interrupted. The focused compatibility run passed Firefox, Chrome, and Edge. The mobile WebKit activation check passed after the test was adapted to WebKit's link focus behavior. The final desktop inventory and insights workflow checks both passed on the tuned API.

## Load benchmark and remaining acceptance targets

`npm --prefix backend run test:performance` generated 10,000 fictional assets and 50,000 stock movements in a fresh database per run. Each case measured 300 HTTP requests from 100 independently authenticated clients after warming the route. The API, driver, and PostgreSQL 19.0 shared a Windows workstation with four logical CPUs and 16 GiB RAM. Node was 24.24.0.

| Route | Baseline p95 | Final p95 | Target | Final HTTP errors |
|---|---:|---:|---:|---:|
| Serialized asset register | 652 ms | 503 ms | <500 ms | 0 |
| Stock balances | 1,059 ms | 692 ms | <500 ms | 0 |
| Bounded movement report | 851 ms | 826 ms | <2,000 ms | 0 |
| Dashboard | 2,504 ms | 1,454 ms | <2,000 ms | 0 |

The dashboard returned nine HTTP errors before query tuning. It returned zero in both follow-up runs. The balance list reached 476 ms in the intermediate run, then 692 ms in the final run. The final benchmark exited with failure because both list routes missed the target. The catalog and insights integration suites passed after the final query changes, including foreign asset filtering, empty-page totals, and dashboard-to-report parity.

## AC-12 follow-up

The failed measurements above are the baseline for this follow-up. PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` on the same fictional fixture found that the serialized register sorted all 10,000 visible tags before taking 25. The stock list materialized full balances and ran balance and reorder joins for all 1,000 pairs before slicing. Prisma query events also recorded four session and grant statements on each authenticated request.

The first pages of the location-scoped register now select ordered candidates through a location-and-tag index and merge them in global tag order. Each location supplies at most the requested offset plus limit. Exact counts and rows still share one statement snapshot. Search, deeper pagination, and department or employee custody scopes retain full scoped filtering. Stock balance queries scope the pair list, filter and count it, and compute incoming receipt quantities only for the selected page. The low-stock filter still evaluates stock and reorder rules before pagination. The session query now reads revocation, expiration, account activity, and grants in one fresh statement per request.

The SQL-only revision passed once, then missed the stock-balance target at 586 ms and the dashboard target at 2,313 ms on a fresh repeat. The final revision sends the already-parameterized session and measured read queries directly through the same PostgreSQL connection pool used by Prisma. This removes ORM processing from those read paths and retains the original pool settings, authorization, response fields, transaction boundaries, benchmark fixture and request schedule.

| Profiled SQL | Prior | Tuned |
|---|---:|---:|
| Serialized register execution | 8.133 ms | 3.787 ms |
| Stock balance execution | 7.038 ms | 2.377 ms |
| Stock balance shared-buffer hits | 6,928 | 143 |
| Session and grant statements | 4 | 1 |

| Route | First final-query run p95 | Confirmation p95 | Target |
|---|---:|---:|---:|
| Serialized asset register | 440 ms | 434 ms | <500 ms |
| Stock balances | 331 ms | 276 ms | <500 ms |
| Bounded movement report | 795 ms | 750 ms | <2,000 ms |
| Dashboard | 1,739 ms | 1,683 ms | <2,000 ms |

Both unchanged 100-client runs used fresh PostgreSQL 19.0 databases and completed with zero HTTP errors across all 1,200 requests per run. The AC-12 performance targets passed locally on both runs.

Targeted identity, catalog, stock and insights regression suites passed all 21 tests. This includes role scope, session revocation, exact first and second page totals across locations, empty pages, low stock and incoming quantities, and dashboard-to-report parity. The new index migration applied to both empty and populated PostgreSQL 19 fixtures, and Prisma reported no schema drift.

The new 320 CSS pixel Chromium check reproduced page-level overflow on maintenance. Flexible grid tracks and shrinkable controls corrected the layout. The rebuilt app passed all seven workspace reflow checks plus unobscured keyboard focus and skip-link activation. The same run had no axe violations in the sampled desktop workspace states. Both final mobile compatibility scenarios passed using emulated Android Chromium and iOS WebKit.

The final manual checks require a participant with a physical Android device and iPhone and access to the fictional pilot environment. Run the inventory, maintenance and custody tasks with touch and device zoom, and read their form labels, validation messages, table headings and dynamic status updates with TalkBack or VoiceOver. A desktop assistive-technology reviewer should also exercise the keyboard path and check NVDA announcements through form completion. AC-12 remains open for these manual checks.

Phase 09 engineering is complete. The approved commit `76adba1d36c7e9a16e238277cbfeb2cca9d711c9` passed all mandatory hosted checks, including PostgreSQL 17 migrations, browser coverage, dependency review, and all isolated integration suites. [GitHub Actions run](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50805266658)
