# Phase 01 verification

Branch is feat/phase-01-foundation. Base is the verified Phase 00 commit 6d9913159ab59b892ad0d2415ee618966a59b87c. The owner approved this base and Phase 01 work after the Phase 00 push.

## Local evidence

Run on Windows with Node 24.24.0 and npm 11.20.0.

| Gate | Result |
|---|---|
| Clean npm ci for each application from its committed lockfile | Both passed using the populated npm cache |
| Prettier and ESLint | Passed for both apps. Fixed the initial PostCSS anonymous-export warning and rechecked the changed file. |
| Strict TypeScript and generated Next.js route types | Passed for both apps |
| Production builds | Passed for both apps. Explicit frontend build and trace roots removed a warning caused by a lockfile outside this repository. |
| Backend unit tests | 3 passed, covering defaults, a configured bind and invalid values |
| Production Playwright smoke | 3 passed. Chromium desktop and mobile emulation rendered the title and live status with no horizontal overflow. The API returned 200 with the exact liveness payload and no-store. One duplicate API check in the mobile project was intentionally skipped. |
| API outage | With the API stopped, the production web server returned HTTP 200 and displayed the unavailable state |
| npm audit --audit-level=moderate | Both app lockfiles reported zero vulnerabilities at verification |
| GitHub Actions | Workflow configured for local-equivalent checks, phase branch pushes and PRs. Hosted execution is pending the authorized push. |

The smoke suite writes desktop and mobile screenshots under frontend/test-results. These are local generated evidence. Playwright emitted a cosmetic Node warning about simultaneous color environment settings. The project keeps the deprecated ESLint 9 pin for compatibility with the Next.js lint plugins. See the [tooling decision](../architecture/foundation-tooling.md).

PostgreSQL migrations, database readiness and identity checks are Phase 02 acceptance work. Full browser coverage and accessibility verification belong to later gates.
