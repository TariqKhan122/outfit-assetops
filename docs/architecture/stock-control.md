# Stock control and reconciliation

The stock control workspace uses the existing inventory catalog and location selectors. NestJS owns grant checks, state transitions, and every posting transaction. Existing receipt and custody workflows continue to own corrections with procurement or employee consequences.

- Consumables transfer through ordered balance locks and paired signed movements in one transaction. A reversal links both compensating movements to their originals and checks unreversed units and the source balance.
- Serialized transfers update only available, unassigned assets. A database trigger increments the version on location, state or condition changes, including changes made by custody or receiving. A reversal requires the post-transfer version and availability to match.
- Counts capture expected quantities and version, plus physical presence and condition for available and quarantined assets. The count owner records every observation. A different scoped manager reviews the submission. Approval holds the referenced stock rows while checking versions and posting signed adjustments. Stale reviews preserve their evidence and permit a linked recount of the original scope.
- The ledger uses existing append-only movements. Reconciliation computes the signed sum and balance in one database snapshot. CSV exports preserve links to source and reversal records, and escape formula-like free text.

Counts allow up to 250 lines per snapshot. Inventory staff can narrow larger locations by item. CSV exports allow 10,000 movements per request and support time and location filters to narrow larger exports. Review requires a location- or site-scoped manager grant held by someone other than the originator.
