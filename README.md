# Outfit AssetOps

Outfit AssetOps is Consultancy Outfit's planned internal system for equipment custody, consumable stock, purchasing, and maintenance.

- [Requirements baseline](docs/requirements/baseline.md)
- [Acceptance criteria and phase gates](docs/requirements/acceptance.md)
- [Requirements traceability](docs/requirements/traceability.md)
- [Discovery decision register](docs/discovery/decision-log.md)
- [Risk register](docs/discovery/risk-register.md)
- [Architecture](docs/architecture/overview.md)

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

## Checks

See the [Phase 01 verification record](docs/qa/phase-01.md) for local results and screenshot locations.

Install the Chromium browser with npx --prefix frontend playwright install chromium. On Linux CI use --with-deps. Run npm run check for formatting, lint, type checking, production builds, unit checks, and browser smoke on desktop and mobile viewports. See package.json for individual tasks. Run npm run build before invoking the unit or smoke tests separately.

The Phase 01 foundation liveness check describes API reachability. PostgreSQL readiness, identity, and inventory functionality begin in later approved phases. See the [tooling decision](docs/architecture/foundation-tooling.md) and [contribution guide](CONTRIBUTING.md).
