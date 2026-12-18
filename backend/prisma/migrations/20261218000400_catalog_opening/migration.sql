-- CreateEnum
CREATE TYPE "OpeningStatus" AS ENUM ('SUBMITTED', 'POSTED', 'REJECTED');

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "manufacturer" TEXT,
ADD COLUMN     "modelName" TEXT;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "normalizedName" TEXT,
ADD COLUMN     "notes" TEXT;

-- AlterTable
ALTER TABLE "PurchaseOrderLine" ADD COLUMN     "destinationId" UUID;

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "openingBatchId" UUID,
ADD COLUMN     "purchaseReference" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "openingBatchId" UUID;

-- CreateTable
CREATE TABLE "OpeningBatch" (
    "id" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "submittedById" UUID NOT NULL,
    "reviewedById" UUID,
    "source" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "rows" JSONB NOT NULL,
    "status" "OpeningStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" TEXT,

    CONSTRAINT "OpeningBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OpeningBatch_operationKey_key" ON "OpeningBatch"("operationKey");

-- CreateIndex
CREATE INDEX "OpeningBatch_status_submittedAt_idx" ON "OpeningBatch"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "OpeningBatch_submittedById_idx" ON "OpeningBatch"("submittedById");

-- CreateIndex
CREATE INDEX "OpeningBatch_reviewedById_idx" ON "OpeningBatch"("reviewedById");

-- CreateIndex
CREATE UNIQUE INDEX "OpeningBatch_locationId_reference_key" ON "OpeningBatch"("locationId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_normalizedName_key" ON "Vendor"("normalizedName");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_destinationId_idx" ON "PurchaseOrderLine"("destinationId");

-- CreateIndex
CREATE INDEX "Asset_openingBatchId_idx" ON "Asset"("openingBatchId");

-- CreateIndex
CREATE INDEX "StockMovement_openingBatchId_idx" ON "StockMovement"("openingBatchId");

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_openingBatchId_fkey" FOREIGN KEY ("openingBatchId") REFERENCES "OpeningBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_openingBatchId_fkey" FOREIGN KEY ("openingBatchId") REFERENCES "OpeningBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBatch" ADD CONSTRAINT "OpeningBatch_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBatch" ADD CONSTRAINT "OpeningBatch_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBatch" ADD CONSTRAINT "OpeningBatch_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve the original Phase 02 vendor records while assigning canonical names.
UPDATE "Vendor" SET "normalizedName" = lower(btrim("name"));
ALTER TABLE "Vendor" ADD CONSTRAINT "vendor_name_canonical"
  CHECK ("normalizedName" IS NULL OR "normalizedName" = lower(btrim("name")));

ALTER TABLE "OpeningBatch"
  ADD CONSTRAINT "opening_batch_source" CHECK (btrim("source") <> '' AND "reference" ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  ADD CONSTRAINT "opening_batch_rows" CHECK (
    CASE WHEN jsonb_typeof("rows") = 'array' THEN jsonb_array_length("rows") BETWEEN 1 AND 250 ELSE false END
  ),
  ADD CONSTRAINT "opening_batch_review" CHECK (
    ("status" = 'SUBMITTED' AND "reviewedById" IS NULL AND "reviewedAt" IS NULL AND "reviewNote" IS NULL)
    OR ("status" <> 'SUBMITTED' AND "reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL
      AND "reviewNote" IS NOT NULL AND btrim("reviewNote") <> '' AND "reviewedById" <> "submittedById")
  );

CREATE FUNCTION protect_opening_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Opening reconciliation cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'SUBMITTED' OR NEW.status = 'SUBMITTED'
    OR ROW(NEW.id, NEW."operationKey", NEW."locationId", NEW."submittedById", NEW.source, NEW.reference, NEW."payloadHash", NEW.rows, NEW."submittedAt")
      IS DISTINCT FROM ROW(OLD.id, OLD."operationKey", OLD."locationId", OLD."submittedById", OLD.source, OLD.reference, OLD."payloadHash", OLD.rows, OLD."submittedAt")
  THEN
    RAISE EXCEPTION 'Only a final review of an unchanged opening reconciliation is allowed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "opening_batch_review_only" BEFORE UPDATE OR DELETE ON "OpeningBatch"
  FOR EACH ROW EXECUTE FUNCTION protect_opening_batch();
