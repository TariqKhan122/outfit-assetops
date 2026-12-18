# Phase 03 catalog and inventory API

All paths below are relative to /api/v1. These operations use the Phase 02 session and origin checks. The [permission matrix](../security/permissions.md) defines authorization. The server applies scope before pagination, totals, balance aggregation, or asset history. OpenAPI is served at /api/v1/docs-json.

| Operation | Request and response |
|---|---|
| GET /inventory/catalog/{kind} | Kind is categories, items, or vendors. Search with q and filter by status (active, archived, all). Items additionally accept tracking. Lists include total, page and pageSize. |
| POST /inventory/catalog/{kind} | Category accepts code and name. Item requires sku, name, tracking (SERIALIZED or CONSUMABLE), unit, categoryCode and optional manufacturer, modelName and description. Vendor requires name and accepts contactName, email, phone and notes. |
| PATCH /inventory/catalog/{kind}/{id} | Validates and updates supplied fields. Existing posted items retain tracking type. |
| DELETE /inventory/catalog/{kind}/{id} | Archives the reference record, subject to dependency checks. Historical references survive. Vendor selection for a new purchasing workflow uses active catalog entries. |
| POST /inventory/catalog/items/import/preview | Body has a csv string. Returns total, valid and row-numbered errors without changes. |
| POST /inventory/catalog/items/import | Revalidates and creates the entire catalog file, or returns errors without inserting rows. |
| GET /inventory/locations | Permitted active storage locations with site, parent and actions available to the session. Use the existing /locations directory CRUD routes for location management. |
| GET /inventory/assets | Filters include q (tag, serial, item name or SKU), locationId and state. |
| GET /inventory/assets/{id} and GET /inventory/assets/{id}/history | Scoped asset record and paginated asset events. Employee-owned asset views omit purchasing evidence and staff-only events and fields. |
| GET /inventory/assets/{id}/label.png | Returns PNG with a QR containing an opaque asset UUID in the application route. The scan opens the same protected workspace view as manual search. |
| GET /inventory/balances | Returns SKU/location on-hand, available, incoming, threshold, lowStock and archive status. Filters include q, locationId and lowStock=true. |
| PUT /inventory/reorder-rules | Supply itemId, locationId and an integer threshold. A null threshold removes the rule. Editing thresholds does not post stock. |
| GET /inventory/opening | Paginated, scoped opening register. Optional locationId. Rows, review note and allowed review action are returned. |
| POST /inventory/opening/preview | Supply locationId and csv or rows. Returns row errors and duplicate serial warnings. |
| POST /inventory/opening | Supply locationId, source, reference, operationKey (UUID), and csv or rows. Creates a pending batch. Identical replay returns the same batch. |
| POST /inventory/opening/{id}/review | Supply decision (APPROVE or REJECT) and note. Independent manager approval posts the complete batch. An identical review replay returns the same terminal status. |

Use page (starting at 1) and pageSize (1–100) on list endpoints. CSV imports accept up to 250 records and 120 KiB, with logical row numbers including the header. Catalog CSV uses sku, name, tracking, unit, categoryCode and optionally manufacturer, modelName, description. Opening CSV uses sku plus quantity for consumables or tag and condition for assets. Optional asset columns are serialNumber, warrantyEndsAt (YYYY-MM-DD) and purchaseReference. The JSON rows representation uses the same field names. Consumables use integer quantities. Reservations remain deferred, so available equals on-hand and incoming is reported separately.
