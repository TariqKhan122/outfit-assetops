# Maintenance and asset lifecycle

The maintenance ticket tracks repair work. The asset state tracks equipment availability. Fault reports preserve related employee evidence in append-only service events on one active ticket. The API locks the asset row before mutating the ticket, and PostgreSQL independently enforces one active ticket per asset.

Triage can put an asset into maintenance immediately. Starting work always makes equipment unavailable. A technician resolves service work with condition evidence, then closes it after a release check. Equipment still held by an employee returns to assigned state if serviceable. Equipment outside custody requires physical intake before stock release. Equipment that fails inspection stays unavailable in quarantine. Custody returns during repair record physical intake and retain the maintenance lock. Cancellation of locked work returns equipment to quarantine. The reason for reopening and cancellation remains in the service history.

Inventory or IT proposes retirement. An independent manager approves or rejects. Where office policy requires clearance, IT must record the evidence reference before approval. A request captures the active assignment ID and explicit exception. Approval fails if a different assignment is active. Retirement closes the authorized assignment and marks the asset terminal in the same transaction. Tags remain permanent. The application records clearance evidence references for externally completed work.

The pilot setting defaults to optional clearance until the office administrator applies the confirmed policy. Before onboarding real devices, IT and the sponsor must confirm clearance applicability, evidence retention, release ownership and service cadence. Scheduled reminder delivery belongs to Phase 08.
