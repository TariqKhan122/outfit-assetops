# ADR-006 PostgreSQL, identity and scope

Phase 02 uses Prisma 7 with its PostgreSQL driver adapter. A clean deployment applies the generated relational migration a SQL migration for checks, partial uniqueness, append-only triggers and role lookup rows, and a migration for relationship indexes. Keep SQL invariants in migration history and test them against PostgreSQL. Use additive migrations as later domains introduce new workflow requirements. Use supported PostgreSQL 15 or later for NULLS NOT DISTINCT; CI targets PostgreSQL 17.

User and employee records have separate lifecycles. Expiring invitation and reset codes let administrators provision accounts without choosing employees' passwords. Keep only token digests in PostgreSQL, use Argon2id through the pinned Node runtime, and revoke active sessions on account or credential changes. An exact-origin check and a same-origin web relay avoid cross-origin session use. Each grant binds role and scope. Audit security-sensitive changes in the same transaction as the mutation.

The owner approved configurable PKR and Asia/Karachi defaults for a Lahore pilot. Fictional data represents one office and its rooms. Additional-site authorization coverage uses independent test fixtures. The directory archive policy keeps historical employee links. Future custody workflows remain responsible for explicit offboarding disposition.

Use separate databases for fictional development, test, staging and production data. The seed requires explicit opt-in, a development/test/demo database and a supplied fictional password. The one-time administrator bootstrap is separate and limited to an empty account directory. Provision production runtime and migrator database roles independently when the deployment target is approved.

References [Prisma customized migrations](https://www.prisma.io/docs/orm/prisma-migrate/workflows/customizing-migrations) and [Node.js Argon2 API](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback).
