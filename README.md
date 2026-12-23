# Outfit AssetOps

Outfit AssetOps is Consultancy Outfit's planned internal system for equipment custody, consumable stock, purchasing, and maintenance.

- [Requirements baseline](docs/requirements/baseline.md)
- [Acceptance criteria and phase gates](docs/requirements/acceptance.md)
- [Requirements traceability](docs/requirements/traceability.md)
- [Discovery decision register](docs/discovery/decision-log.md)
- [Risk register](docs/discovery/risk-register.md)
- [Architecture](docs/architecture/overview.md)
- [Deployment and recovery](docs/operations/deployment.md)
- [Administrator guide](docs/operations/administrator.md)
- [End-user manual](docs/operations/user-guide.md)
- [Evaluator walkthrough](docs/operations/evaluator.md)
- [API reference](docs/api/README.md)
- [Final verification and release gates](docs/qa/phase-10.md)

## Local development

Install Node 24.24.0 and npm 11.20.0. From the repository root, run:

```sh
npm run setup
```

On PowerShell installations that restrict npm.ps1, use npm.cmd in the same commands. Start each app in a separate terminal.

```sh
npm run dev:api
npm run dev:web
```

Open http://127.0.0.1:3000. The API listens on http://127.0.0.1:3001 by default and responds at /api/v1/health/live. Restart the API after editing backend source.

The apps use local defaults. For overrides, copy backend/.env.example to backend/.env and frontend/.env.example to frontend/.env.local. A malformed API bind address, port or web API origin fails startup. The built web app expects the same API origin configuration as development.

## PostgreSQL and accounts

Provision PostgreSQL 17 to match the hosted CI baseline. Copy the backend environment example and set DATABASE_URL to that database. Use the example's APP_ORIGIN when opening the local web server. Apply migrations and build the API.

```sh
npm --prefix backend run db:migrate
npm --prefix backend run build
```

For a fictional demo, set ALLOW_FICTIONAL_SEED=1 and a locally chosen DEMO_PASSWORD of at least 12 characters, then run `npm --prefix backend run db:seed`. The database name must end in _dev, _test, or _demo. Sign in as samira.q@example.test, zayan.m@example.test, noor.g@example.test, or mira.s@example.test with the locally chosen password. The seed leaves existing passwords and inventory postings in place on reruns. Keep local passwords out of committed files.

For an empty real user directory, securely inject BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD and run `npm --prefix backend run db:bootstrap-admin` once. Remove those variables afterward. Production requires an HTTPS APP_ORIGIN and a PostgreSQL URL. Have the first administrator invite users and assign grants from the workspace after sign-in. Administrators deliver one-time access codes through an approved private channel.

Read the [ERD](docs/database/erd.md), [API contract](docs/api/phase-02.md), and [permission matrix](docs/security/permissions.md). Access the generated contract at `/api/v1/docs-json`.

## Catalog and inventory

From the signed-in workspace, open Inventory to browse catalog items, assets, consumable balances, storage locations and opening reconciliations. In the fictional demo, sign in as zayan.m@example.test to submit an opening batch and as mira.s@example.test to review and post it. New consumable reconciliation requires an unposted SKU/location pair. For an asset, use an active serialized SKU such as DEMO-LAP-14 and a new permanent tag.

See the [Phase 03 API contract](docs/api/phase-03.md), [reconciliation decision](docs/architecture/catalog-inventory.md), and [verification record](docs/qa/phase-03.md). Run `npm --prefix backend run test:catalog` against the separately migrated TEST_DATABASE_URL.

## Procurement and receiving

Open Procurement from the signed-in workspace. In the fictional demo, use zayan.m@example.test to request and receive, mira.s@example.test for independent review, and hamza.n@example.test to create and issue orders. The fictional vendor is Fictional Lahore Office Supply. Enter invoice or delivery-note uploads from an order or receipt. Files remain held until a configured scanner clears them. See the [procurement API](docs/api/phase-04.md), [receiving and document decision](docs/architecture/procurement-receiving.md), and [verification record](docs/qa/phase-04.md).

To run the PostgreSQL procurement checks, use the migrated isolated TEST_DATABASE_URL and run `npm --prefix backend run test:procurement` after building.

## Employee requests and custody

Open Employee requests and custody from the workspace. In the fictional demo, noor.g@example.test requests equipment and acknowledges custody, mira.s@example.test reviews requests and return exceptions, and zayan.m@example.test posts handovers and inspections. Use the Offboarding view for archived employees with outstanding equipment.

See the [custody API](docs/api/phase-05.md), [custody and returns decision](docs/architecture/employee-custody.md), and [verification record](docs/qa/phase-05.md). The PostgreSQL integration suite runs with `npm --prefix backend run test:custody` after building and migrating the isolated TEST_DATABASE_URL.

## Stock control and reconciliation

Open Stock control from the workspace. The fictional inventory officer can move stock between the equipment store and Cabinet A, start a physical count, record observations, and submit it. The fictional HR Officer reviews the evidence. Reconciliation compares balances to signed ledger totals for each item and location.

See the [stock control API](docs/api/phase-06.md), [posting and reconciliation design](docs/architecture/stock-control.md), and [verification record](docs/qa/phase-06.md). After migration and build, run `npm --prefix backend run test:stock` against a dedicated TEST_DATABASE_URL.

## Maintenance and asset lifecycle

Open Maintenance and lifecycle from the workspace. In the fictional demo, Noor Gill can report a fault on equipment in her custody, Asad Saleem can manage repair and release, and Mira Siddiqui can review retirement. Administration controls whether an office requires IT clearance before retirement approval.

See the [maintenance API](docs/api/phase-07.md), [lifecycle design](docs/architecture/maintenance.md), and [verification record](docs/qa/phase-07.md). After migration and build, run `npm --prefix backend run test:maintenance` against a dedicated TEST_DATABASE_URL.

## Insights, reminders, and audit

Open Insights and reports for dashboard drill-downs and filterable CSV reports. Open Notifications for your inbox. Authorized auditors can search redacted audit evidence, and global administrators can inspect reminder run status.

The API process checks for reminder work every minute. Defaults evaluate stock every 15 minutes, start daily office-local reminders at 09:00, and look seven days ahead for scheduled service. Set the reminder variables in `backend/.env.example` for the pilot environment. See the [API contract](docs/api/phase-08.md), [analytics and scheduler design](docs/architecture/insights.md), and [verification record](docs/qa/phase-08.md).

## Checks

For the hardening browser matrix, set `TEST_BROWSER_MATRIX=portable` and install Playwright Chromium, Firefox, and WebKit. Use `installed` to include locally installed Google Chrome and Microsoft Edge. Set `TEST_DEMO_PASSWORD` and use a fresh migrated browser database for the fictional authenticated scenarios.

For the SRS load benchmark, build the backend and set `BENCHMARK_DATABASE_URL` to a migrated loopback PostgreSQL database ending in `_bench_test`. Run `npm --prefix backend run test:performance` with other workloads stopped. The benchmark records p95 latency and HTTP failures for 100 concurrent authenticated clients.

See the [Phase 02 verification record](docs/qa/phase-02.md) for results and pending hosted checks.

See the [Phase 01 verification record](docs/qa/phase-01.md) for local results and screenshot locations.

Install the Chromium browser with npx --prefix frontend playwright install chromium. On Linux CI use --with-deps. Run npm run check for formatting, lint, type checking, production builds, unit checks, and browser smoke on desktop and mobile viewports. See package.json for individual tasks. Run npm run build before invoking the unit or smoke tests separately.

For database integration tests, migrate an isolated database with a name ending in _test, set TEST_DATABASE_URL to its URL, build, and run `npm --prefix backend run test:integration`. For the authenticated browser smoke test, set DATABASE_URL to a freshly migrated test database and TEST_DEMO_PASSWORD to a locally chosen test password. The browser runner seeds that database before startup. Keep the same password when rerunning against an already seeded database. The foundation liveness probe and the PostgreSQL readiness probe are available at `/api/v1/health/live` and `/api/v1/health/ready`.

See the [tooling decision](docs/architecture/foundation-tooling.md) and [contribution guide](CONTRIBUTING.md).
