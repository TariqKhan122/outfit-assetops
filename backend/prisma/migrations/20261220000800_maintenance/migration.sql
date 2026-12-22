-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "retirementClearanceRequired" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MaintenanceTicket" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "previousState" "AssetState",
ADD COLUMN     "releaseState" "AssetState",
ADD COLUMN     "resolutionCondition" "AssetCondition",
ADD COLUMN     "serviceDate" DATE;

-- AlterTable
ALTER TABLE "ServiceEvent" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'NOTE',
ADD COLUMN     "photo" BYTEA,
ADD COLUMN     "photoType" TEXT;

-- CreateTable
CREATE TABLE "RetirementRequest" (
    "custodyAssignmentId" UUID,
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "requesterId" UUID NOT NULL,
    "reviewerId" UUID,
    "clearedById" UUID,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "category" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "disposition" TEXT NOT NULL,
    "custodyException" TEXT,
    "clearanceReference" TEXT,
    "clearedAt" TIMESTAMPTZ(3),
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetirementRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RetirementRequest_assetId_status_idx" ON "RetirementRequest"("assetId", "status");

-- CreateIndex
CREATE INDEX "RetirementRequest_requesterId_idx" ON "RetirementRequest"("requesterId");

-- CreateIndex
CREATE INDEX "RetirementRequest_reviewerId_idx" ON "RetirementRequest"("reviewerId");

-- CreateIndex
CREATE INDEX "RetirementRequest_clearedById_idx" ON "RetirementRequest"("clearedById");

-- AddForeignKey
ALTER TABLE "RetirementRequest" ADD CONSTRAINT "RetirementRequest_custodyAssignmentId_fkey" FOREIGN KEY ("custodyAssignmentId") REFERENCES "Assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetirementRequest" ADD CONSTRAINT "RetirementRequest_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetirementRequest" ADD CONSTRAINT "RetirementRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetirementRequest" ADD CONSTRAINT "RetirementRequest_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetirementRequest" ADD CONSTRAINT "RetirementRequest_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX maintenance_one_active_ticket_per_asset
  ON "MaintenanceTicket" ("assetId") WHERE status IN ('OPEN', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED');
CREATE UNIQUE INDEX retirement_one_pending_per_asset
  ON "RetirementRequest" ("assetId") WHERE status = 'PENDING';

ALTER TABLE "RetirementRequest" ADD CONSTRAINT retirement_review_shape CHECK (
  status IN ('PENDING', 'APPROVED', 'REJECTED')
  AND category IN ('UNSERVICEABLE', 'LOST', 'OBSOLETE')
  AND disposition IN ('RECYCLE', 'DISPOSE', 'DONATE', 'WRITE_OFF')
  AND ("reviewerId" IS NULL OR "requesterId" <> "reviewerId")
  AND ((status = 'PENDING' AND "reviewedAt" IS NULL AND "reviewerId" IS NULL AND "reviewReason" IS NULL)
    OR (status <> 'PENDING' AND "reviewedAt" IS NOT NULL AND "reviewerId" IS NOT NULL AND "reviewReason" IS NOT NULL))
  AND (( "clearedAt" IS NULL AND "clearedById" IS NULL AND "clearanceReference" IS NULL)
    OR ("clearedAt" IS NOT NULL AND "clearedById" IS NOT NULL AND "clearanceReference" IS NOT NULL))
  AND ("custodyAssignmentId" IS NULL OR "custodyException" IS NOT NULL)
);

ALTER TABLE "ServiceEvent" ADD CONSTRAINT service_event_photo_shape CHECK (
  (photo IS NULL AND "photoType" IS NULL)
  OR (kind = 'FAULT' AND photo IS NOT NULL AND octet_length(photo) BETWEEN 1 AND 131072
    AND "photoType" IS NOT NULL AND "photoType" IN ('image/png', 'image/jpeg'))
);
CREATE TRIGGER service_event_append_only BEFORE UPDATE OR DELETE ON "ServiceEvent"
FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();

CREATE FUNCTION protect_retired_asset() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state = 'RETIRED' AND (NEW.state, NEW."locationId", NEW.condition) IS DISTINCT FROM
    (OLD.state, OLD."locationId", OLD.condition) THEN
    RAISE EXCEPTION 'Retired equipment is terminal' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'RETIRED' AND OLD.state <> 'RETIRED' AND (
    EXISTS (SELECT 1 FROM "Assignment" WHERE "assetId" = OLD.id AND "closedAt" IS NULL)
    OR EXISTS (SELECT 1 FROM "MaintenanceTicket" WHERE "assetId" = OLD.id AND status IN ('OPEN','TRIAGED','IN_PROGRESS','RESOLVED'))
  ) THEN
    RAISE EXCEPTION 'Retirement requires closed custody and maintenance' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER asset_retirement_terminal BEFORE UPDATE ON "Asset"
FOR EACH ROW EXECUTE FUNCTION protect_retired_asset();
