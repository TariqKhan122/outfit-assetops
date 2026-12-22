-- Keep canonical business keys consistent across all database writers.
ALTER TABLE "Site" ADD CONSTRAINT "site_code_canonical" CHECK ("code" = upper(btrim("code")) AND "code" <> '');
ALTER TABLE "Department" ADD CONSTRAINT "department_code_canonical" CHECK ("code" = upper(btrim("code")) AND "code" <> '');
ALTER TABLE "Location" ADD CONSTRAINT "location_code_canonical" CHECK ("code" = upper(btrim("code")) AND "code" <> ''),
  ADD CONSTRAINT "location_not_own_parent" CHECK ("parentId" IS DISTINCT FROM "id");
ALTER TABLE "Employee" ADD CONSTRAINT "employee_number_canonical" CHECK ("employeeNumber" = upper(btrim("employeeNumber")) AND "employeeNumber" <> ''),
  ADD CONSTRAINT "employee_email_canonical" CHECK ("email" = lower(btrim("email")) AND "email" <> '');
ALTER TABLE "User" ADD CONSTRAINT "user_email_canonical" CHECK ("email" = lower(btrim("email")) AND "email" <> '');
ALTER TABLE "Item" ADD CONSTRAINT "item_sku_canonical" CHECK ("sku" = upper(btrim("sku")) AND "sku" <> '');
ALTER TABLE "Asset" ADD CONSTRAINT "asset_tag_canonical" CHECK ("tag" = upper(btrim("tag")) AND "tag" <> '');

INSERT INTO "Role" ("id", "code")
SELECT gen_random_uuid(), unnest(enum_range(NULL::"RoleCode"));

CREATE UNIQUE INDEX "RoleGrant_scope_unique"
  ON "RoleGrant" ("userId", "roleId", "siteId", "departmentId", "locationId") NULLS NOT DISTINCT;
ALTER TABLE "RoleGrant" ADD CONSTRAINT "grant_site_required_for_subscope"
  CHECK ("siteId" IS NOT NULL OR ("departmentId" IS NULL AND "locationId" IS NULL));

CREATE UNIQUE INDEX "Assignment_one_active_per_asset" ON "Assignment" ("assetId") WHERE "closedAt" IS NULL;
CREATE UNIQUE INDEX "MaintenanceTicket_one_active_per_asset"
  ON "MaintenanceTicket" ("assetId") WHERE "status" IN ('OPEN', 'TRIAGED', 'IN_PROGRESS');
ALTER TABLE "Assignment" ADD CONSTRAINT "assignment_dates_order"
  CHECK (("closedAt" IS NULL OR "closedAt" >= "issuedAt") AND ("dueAt" IS NULL OR "dueAt" >= "issuedAt")
    AND ("acknowledgedAt" IS NULL OR "acknowledgedAt" >= "issuedAt"));

ALTER TABLE "StockBalance" ADD CONSTRAINT "stock_balance_nonnegative" CHECK ("quantity" >= 0 AND "version" >= 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT "stock_movement_nonzero" CHECK ("quantity" <> 0);
ALTER TABLE "Transfer" ADD CONSTRAINT "transfer_distinct_locations" CHECK ("sourceId" <> "destinationId");
ALTER TABLE "ReorderRule" ADD CONSTRAINT "reorder_threshold_nonnegative" CHECK ("threshold" >= 0);
ALTER TABLE "RequestLine" ADD CONSTRAINT "request_line_quantity" CHECK ("requested" > 0 AND "approved" BETWEEN 0 AND "requested");
ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "purchase_request_line_quantity" CHECK ("requested" > 0 AND "approved" BETWEEN 0 AND "requested");
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "purchase_order_line_quantity" CHECK ("ordered" > 0 AND "cancelled" BETWEEN 0 AND "ordered"),
  ADD CONSTRAINT "purchase_order_line_amounts" CHECK ("unitCost" >= 0 AND "tax" >= 0);
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "receipt_line_quantities" CHECK ("accepted" >= 0 AND "quarantined" >= 0 AND "rejected" >= 0
  AND "accepted"::bigint + "quarantined" + "rejected" > 0);
ALTER TABLE "Fulfillment" ADD CONSTRAINT "fulfillment_source" CHECK ("quantity" > 0
  AND num_nonnulls("movementId", "assignmentId") = 1 AND ("assignmentId" IS NULL OR "quantity" = 1)
  AND ("requestLineId" IS NOT NULL OR nullif(btrim("reason"), '') IS NOT NULL));
ALTER TABLE "CountLine" ADD CONSTRAINT "count_line_target" CHECK (
  ("balanceId" IS NOT NULL AND "assetId" IS NULL AND "snapshotVersion" IS NOT NULL AND "snapshotVersion" >= 0 AND "expected" >= 0 AND "counted" >= 0) OR
  ("assetId" IS NOT NULL AND "balanceId" IS NULL AND "snapshotVersion" IS NULL AND "expected" BETWEEN 0 AND 1 AND "counted" BETWEEN 0 AND 1));
ALTER TABLE "Approval" ADD CONSTRAINT "approval_independent" CHECK ("requesterId" <> "decidedById"),
  ADD CONSTRAINT "approval_one_target" CHECK (num_nonnulls("requestId", "purchaseRequestId", "orderId", "adjustmentId", "assetId") = 1);
ALTER TABLE "Attachment" ADD CONSTRAINT "attachment_size_and_parent" CHECK ("bytes" > 0 AND num_nonnulls("orderId", "receiptId") = 1);
ALTER TABLE "ServiceEvent" ADD CONSTRAINT "service_cost_currency" CHECK (("cost" IS NULL AND "currency" IS NULL) OR ("cost" >= 0 AND "cost" IS NOT NULL AND "currency" IS NOT NULL));

CREATE FUNCTION reject_immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% records are append-only', TG_TABLE_NAME USING ERRCODE = '23514';
END
$$;

CREATE TRIGGER "stock_movement_append_only" BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
CREATE TRIGGER "audit_event_append_only" BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
CREATE TRIGGER "asset_event_append_only" BEFORE UPDATE OR DELETE ON "AssetEvent"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();

CREATE FUNCTION protect_asset_tag() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Assets cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF NEW."tag" IS DISTINCT FROM OLD."tag" THEN
    RAISE EXCEPTION 'Asset tags are permanent' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "asset_tag_permanent" BEFORE DELETE OR UPDATE OF "tag" ON "Asset"
  FOR EACH ROW EXECUTE FUNCTION protect_asset_tag();

CREATE FUNCTION check_item_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  current_tracking "TrackingType";
BEGIN
  SELECT "tracking" INTO current_tracking FROM "Item" WHERE "id" = NEW."itemId" FOR SHARE;
  IF current_tracking::text IS DISTINCT FROM TG_ARGV[0] THEN
    RAISE EXCEPTION 'Item tracking must be % for %', TG_ARGV[0], TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "asset_requires_serialized_item" BEFORE INSERT OR UPDATE OF "itemId" ON "Asset"
  FOR EACH ROW EXECUTE FUNCTION check_item_tracking('SERIALIZED');
CREATE TRIGGER "balance_requires_consumable_item" BEFORE INSERT OR UPDATE OF "itemId" ON "StockBalance"
  FOR EACH ROW EXECUTE FUNCTION check_item_tracking('CONSUMABLE');

CREATE FUNCTION protect_used_item_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."tracking" IS DISTINCT FROM OLD."tracking" AND (
    EXISTS (SELECT 1 FROM "Asset" WHERE "itemId" = OLD."id") OR
    EXISTS (SELECT 1 FROM "StockBalance" WHERE "itemId" = OLD."id") OR
    EXISTS (SELECT 1 FROM "RequestLine" WHERE "itemId" = OLD."id") OR
    EXISTS (SELECT 1 FROM "PurchaseRequestLine" WHERE "itemId" = OLD."id") OR
    EXISTS (SELECT 1 FROM "PurchaseOrderLine" WHERE "itemId" = OLD."id")
  ) THEN
    RAISE EXCEPTION 'Tracking type cannot change after use' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "used_item_tracking_immutable" BEFORE UPDATE OF "tracking" ON "Item"
  FOR EACH ROW EXECUTE FUNCTION protect_used_item_tracking();

CREATE FUNCTION check_active_assignment_employee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."closedAt" IS NULL AND NOT EXISTS (
    SELECT 1 FROM "Employee" WHERE "id" = NEW."employeeId" AND "archivedAt" IS NULL FOR SHARE
  ) THEN
    RAISE EXCEPTION 'Active assignment requires an active employee' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "assignment_requires_active_employee" BEFORE INSERT OR UPDATE OF "employeeId" ON "Assignment"
  FOR EACH ROW EXECUTE FUNCTION check_active_assignment_employee();
