# Phase 07 verification

Branch `feat/phase-07-maintenance` is based on Phase 06 commit `795899e2a621f679da32540030349483c4b6668d`. [Phase 06 hosted CI passed on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50304302003).

| Gate | Local evidence |
|---|---|
| FR-M01 | Concurrent fault reports linked to one active ticket. The employee could read their own report and photo. An out-of-scope technician could access neither. |
| FR-M02 and FR-M03 | The suite exercised technician assignment, scheduling, transitions, overdue work, cost entry, and maintenance locking. It rejected out-of-order transitions and direct issue while locked. A physical return recorded during repair preserved the maintenance lock and closed custody. |
| FR-M04 | Assigned equipment returned to its existing custody after the release check. Unassigned equipment required physical intake confirmation before stock release. Warranty and next-service dates appeared in the alert queue. |
| FR-M05 and CO-02 | Retirement required an explicit custody exception, an independent manager, and IT clearance when enabled. Approval closed the documented assignment. PostgreSQL rejected reactivating retired equipment. |
| FR-M06 | Scoped maintenance CSV, overdue filtering, warranty and service alerts, and ticket history were exercised with fictional records. |
| Regression | Five custody integration tests passed against the migrated Phase 06 fixture database. |
| Chromium desktop | Maintenance and custody scenarios passed. The final focused maintenance run also verified choosing a technician and scheduling the ticket before releasing it back to employee custody. |
| Migration | All eight migrations applied on fresh PostgreSQL 19 databases. Phase 07 upgraded the populated Phase 06 fixture database with no Prisma schema drift. |
| Quality | Four maintenance integration tests, backend compilation, the frontend production build, lint, and formatting passed. |

T08 and AC-09 are the Phase 07 gates. [Hosted CI passed on PostgreSQL 17](https://github.com/TariqKhan122/outfit-assetops/actions/runs/50745389205) at commit `d54bc153a7a10e7eb1864ee52b30cf10d77703b6`. Preventive maintenance cadence and retention remain pending stakeholder confirmation.
