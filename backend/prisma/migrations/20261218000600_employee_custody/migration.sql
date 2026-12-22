-- CreateEnum
CREATE TYPE "CustodyCaseKind" AS ENUM ('ASSET_RETURN', 'CONSUMABLE_RETURN', 'LOSS', 'DAMAGE');

-- CreateEnum
CREATE TYPE "CustodyCaseStatus" AS ENUM ('PENDING', 'COMPLETED', 'REJECTED');

-- AlterEnum
ALTER TYPE "RequestStatus" ADD VALUE 'CANCELLED_REMAINDER';

-- AlterTable
ALTER TABLE "EmployeeRequest" ADD COLUMN     "createdById" UUID,
ADD COLUMN     "desiredOn" DATE,
ADD COLUMN     "submittedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "closeReason" TEXT,
ADD COLUMN     "escalatedAt" TIMESTAMPTZ(3),
ADD COLUMN     "issueDepartmentId" UUID,
ADD COLUMN     "issueLocationId" UUID;

-- AlterTable
ALTER TABLE "Fulfillment" ADD COLUMN     "employeeId" UUID,
ADD COLUMN     "operationKey" UUID,
ADD COLUMN     "payloadHash" CHAR(64);

-- CreateTable
CREATE TABLE "CustodyCase" (
    "id" UUID NOT NULL,
    "kind" "CustodyCaseKind" NOT NULL,
    "status" "CustodyCaseStatus" NOT NULL DEFAULT 'PENDING',
    "assignmentId" UUID,
    "fulfillmentId" UUID,
    "quantity" INTEGER,
    "openedById" UUID NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMPTZ(3),
    "resolution" TEXT,
    "returnMovementId" UUID,

    CONSTRAINT "CustodyCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustodyCase_returnMovementId_key" ON "CustodyCase"("returnMovementId");

-- CreateIndex
CREATE INDEX "CustodyCase_assignmentId_idx" ON "CustodyCase"("assignmentId");

-- CreateIndex
CREATE INDEX "CustodyCase_fulfillmentId_idx" ON "CustodyCase"("fulfillmentId");

-- CreateIndex
CREATE INDEX "CustodyCase_openedById_idx" ON "CustodyCase"("openedById");

-- CreateIndex
CREATE INDEX "CustodyCase_resolvedById_idx" ON "CustodyCase"("resolvedById");

-- CreateIndex
CREATE INDEX "CustodyCase_status_openedAt_idx" ON "CustodyCase"("status", "openedAt");

-- CreateIndex
CREATE INDEX "EmployeeRequest_createdById_idx" ON "EmployeeRequest"("createdById");

-- CreateIndex
CREATE INDEX "Assignment_issueLocationId_idx" ON "Assignment"("issueLocationId");

-- CreateIndex
CREATE INDEX "Assignment_issueDepartmentId_idx" ON "Assignment"("issueDepartmentId");

-- CreateIndex
CREATE INDEX "Assignment_dueAt_idx" ON "Assignment"("dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Fulfillment_operationKey_key" ON "Fulfillment"("operationKey");

-- CreateIndex
CREATE INDEX "Fulfillment_employeeId_idx" ON "Fulfillment"("employeeId");

-- AddForeignKey
ALTER TABLE "EmployeeRequest" ADD CONSTRAINT "EmployeeRequest_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_issueLocationId_fkey" FOREIGN KEY ("issueLocationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_issueDepartmentId_fkey" FOREIGN KEY ("issueDepartmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fulfillment" ADD CONSTRAINT "Fulfillment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyCase" ADD CONSTRAINT "CustodyCase_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyCase" ADD CONSTRAINT "CustodyCase_fulfillmentId_fkey" FOREIGN KEY ("fulfillmentId") REFERENCES "Fulfillment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyCase" ADD CONSTRAINT "CustodyCase_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyCase" ADD CONSTRAINT "CustodyCase_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyCase" ADD CONSTRAINT "CustodyCase_returnMovementId_fkey" FOREIGN KEY ("returnMovementId") REFERENCES "StockMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing assignments retain their issue context when known.
UPDATE "Assignment" a SET "issueLocationId" = s."locationId", "issueDepartmentId" = e."departmentId"
FROM "Asset" s, "Employee" e WHERE s.id = a."assetId" AND e.id = a."employeeId" AND a."closedAt" IS NULL;

ALTER TABLE "Fulfillment" ADD CONSTRAINT "fulfillment_operation_context"
  CHECK ("operationKey" IS NULL OR ("payloadHash" IS NOT NULL AND "employeeId" IS NOT NULL));

CREATE FUNCTION guard_employee_fulfillment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  maximum integer;
  employed_id uuid;
  approved_department uuid;
  request_state text;
  already_issued bigint;
BEGIN
  IF NEW."requestLineId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT l.approved, r."requesterId", r."departmentId", r.status::text
  INTO maximum, employed_id, approved_department, request_state
  FROM "RequestLine" l JOIN "EmployeeRequest" r ON r.id = l."requestId"
  WHERE l.id = NEW."requestLineId" FOR UPDATE OF l;
  SELECT COALESCE(sum(quantity),0) INTO already_issued FROM "Fulfillment" WHERE "requestLineId" = NEW."requestLineId";
  IF request_state IS NULL OR request_state NOT IN ('APPROVED','PARTIALLY_FULFILLED')
      OR NEW."employeeId" IS DISTINCT FROM employed_id OR NEW."departmentId" <> approved_department
      OR already_issued + NEW.quantity > maximum THEN
    RAISE EXCEPTION 'Fulfillment violates approved request capacity or recipient' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "employee_fulfillment_guard" BEFORE INSERT ON "Fulfillment"
  FOR EACH ROW EXECUTE FUNCTION guard_employee_fulfillment();
CREATE TRIGGER "fulfillment_append_only" BEFORE UPDATE OR DELETE ON "Fulfillment"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();

ALTER TABLE "CustodyCase" ADD CONSTRAINT "custody_case_source" CHECK (
  (kind = 'CONSUMABLE_RETURN' AND "fulfillmentId" IS NOT NULL AND "assignmentId" IS NULL AND quantity IS NOT NULL AND quantity > 0)
  OR (kind <> 'CONSUMABLE_RETURN' AND "assignmentId" IS NOT NULL AND "fulfillmentId" IS NULL AND quantity IS NULL)
);
ALTER TABLE "CustodyCase" ADD CONSTRAINT "custody_case_resolution" CHECK (
  (status = 'PENDING' AND "resolvedById" IS NULL AND "resolvedAt" IS NULL AND resolution IS NULL)
  OR (status <> 'PENDING' AND "resolvedById" IS NOT NULL AND "resolvedAt" IS NOT NULL AND length(btrim(resolution)) > 0 AND resolution IS NOT NULL
    AND (kind = 'ASSET_RETURN' OR "resolvedById" <> "openedById"))
);
ALTER TABLE "CustodyCase" ADD CONSTRAINT "custody_case_movement" CHECK (
  (kind = 'CONSUMABLE_RETURN' AND status = 'COMPLETED') = ("returnMovementId" IS NOT NULL)
);
CREATE UNIQUE INDEX "CustodyCase_one_pending_assignment" ON "CustodyCase" ("assignmentId") WHERE status = 'PENDING';
CREATE UNIQUE INDEX "CustodyCase_one_pending_fulfillment" ON "CustodyCase" ("fulfillmentId") WHERE status = 'PENDING';

CREATE FUNCTION protect_custody_case() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Custody cases are retained' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'PENDING' OR NEW.status = 'PENDING'
    OR ROW(NEW.id, NEW.kind, NEW."assignmentId", NEW."fulfillmentId", NEW.quantity, NEW."openedById", NEW."openedAt", NEW.reason)
      IS DISTINCT FROM ROW(OLD.id, OLD.kind, OLD."assignmentId", OLD."fulfillmentId", OLD.quantity, OLD."openedById", OLD."openedAt", OLD.reason)
  THEN
    RAISE EXCEPTION 'Only a terminal resolution may update a custody case' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "custody_case_resolution_only" BEFORE UPDATE OR DELETE ON "CustodyCase"
  FOR EACH ROW EXECUTE FUNCTION protect_custody_case();
CREATE TRIGGER "return_inspection_append_only" BEFORE UPDATE OR DELETE ON "ReturnInspection"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
