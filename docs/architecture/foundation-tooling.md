# ADR-005 Foundation tooling and health boundary

Use Node 24.24.0 and npm 11.20.0 for development and CI. Each application has its own lockfile to support independent clean installs. Root scripts coordinate tasks and keep runtime dependencies in their respective app. Use TypeScript strict mode, ESLint, Prettier, Node's test runner for configuration validation, and Playwright for the built web/API smoke test. ESLint 9 is pinned for compatibility with the React, accessibility and import plugins in eslint-config-next 16.5.3. The registry marks this lint-tool release as deprecated. Revisit the pin when the plugins support ESLint 10.

The API defaults to a loopback bind. The web server checks API liveness over a configured server-side origin and presents an unavailable state when the check fails. No browser-facing API origin or cross-origin policy is required at this stage. Liveness confirms the process responds. Add database-backed readiness when the database is introduced in Phase 02.

References: [Next.js installation](https://nextjs.org/docs/app/getting-started/installation) and [NestJS first steps](https://docs.nestjs.com/first-steps).
