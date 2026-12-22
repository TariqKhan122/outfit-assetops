# ADR-007 Catalog and opening reconciliation

Catalog records are company-wide reference data. A site-wide inventory grant can maintain categories and items. A site-wide procurement grant can maintain vendors. This suits the Lahore pilot, where globally shared names and SKUs would otherwise require duplicate entry. Before expanding to multiple operating offices, confirm the owner of catalog-wide edits.

Physical balances, assets, storage locations and opening reconciliations are scoped. Employee access to serialized assets follows active custody. The overview derives on-hand from recorded balances and incoming from issued order lines with an explicit destination and unreceived quantity. Reservations are outside the approved baseline. Later purchasing and custody phases use these relations and append typed asset events for their workflows.

Persist checked opening rows, source, reference and a digest under a client operation UUID. The API rechecks the batch at approval. A manager with the location's scope must be independent of the submitter. Approval locks the batch and location and writes all assets, stock balances, immutable opening movements and audit evidence in one transaction. Terminal review states and original batch data are protected by database constraints. A stale quantity or duplicate asset tag rejects the posting as a whole. A rejected batch is retained as evidence.

The migration adds catalog manufacturer/model/contact data and the opening batch relationships. Existing vendor names are canonicalized by trimming and lowercasing. Any legacy case-insensitive duplicate vendor names must be merged before running this migration on a database populated outside the supported Phase 02 paths. The test migration upgrades the supported schema without resets.
