# Stock control API

These routes use `/api/v1/stock-control`, the existing session cookie, and the configured origin for mutations. UUIDs identify records and operation keys. List routes accept `page` and `pageSize`. Generated OpenAPI is available at `/api/v1/docs-json`.

| Method and route | Input and outcome |
|---|---|
| GET /transfers | Paginated history visible only when both locations are in scope. |
| POST /transfers | Send `operationKey`, `sourceId`, `destinationId`, `reason`, and either `assetId` or `itemId` with integer `quantity`. Returns the transfer ID. |
| POST /transfers/{id}/reverse | Send `operationKey`, `reason`, and `quantity` for a consumable reversal. An asset transfer reverses as a whole. |
| GET /counts | Paginated counts in scope. |
| GET /counts/{id} | Snapshot, observations, linked count reference, and review evidence. |
| POST /counts | Send `operationKey`, `locationId`, and optional `itemId` to limit the count. To recount, send `replacesId` and the same location. The new count inherits the original item scope. |
| POST /counts/{id}/actions | `observe` takes `lineId`, `counted`, `condition` for a present asset, and `reason` for a variance. `submit` requires a complete count. `approve` and `reject` require `reason`. A stale approval returns `RECOUNT_REQUIRED`. |
| GET /ledger | Filter by `itemId`, `locationId`, movement `kind`, source `reference`, `actorId` or actor name `actor`, and inclusive dates `from` and `to` in the office timezone. |
| GET /ledger.csv | Same filters, up to 10,000 movements. CSV timestamps use UTC. |
| POST /ledger/{id}/reverse | Send `operationKey`, integer `quantity`, and `reason` for an opening or adjustment movement. |
| GET /reconciliation | Optional `itemId` and `locationId`. Rows include balance, signed ledger total, and difference as balance minus ledger. The ledger total and difference are strings to preserve integer precision. |

Exact operation-key replays return the original posting ID. Conflicting reuse, invalid transition, insufficient stock, and reversal beyond the unreversed quantity return 409. The API returns 403 for actions outside authority and 404 for inaccessible scoped records.
