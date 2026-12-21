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

AC-12 remains open for repeatable list latency and broader manual accessibility evidence. The Phase 09 hosted branch check on PostgreSQL 17 awaits push authorization. The benchmark runs separately from CI because its latency measurements depend on the workstation and database resources.
