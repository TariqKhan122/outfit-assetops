-- AlterEnum
ALTER TYPE "CountStatus" ADD VALUE 'RECOUNT_REQUIRED';

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "stockVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Transfer" ADD COLUMN     "assetId" UUID,
ADD COLUMN     "assetVersion" INTEGER,
ADD COLUMN     "itemId" UUID,
ADD COLUMN     "payloadHash" CHAR(64),
ADD COLUMN     "reversesTransferId" UUID,
ADD COLUMN     "units" INTEGER;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "payloadHash" CHAR(64);

-- AlterTable
ALTER TABLE "StockCount" ADD COLUMN     "reference" TEXT,
ADD COLUMN     "replacesId" UUID,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMPTZ(3),
ADD COLUMN     "reviewedById" UUID,
ADD COLUMN     "submittedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "CountLine" ADD COLUMN     "assetSnapshotVersion" INTEGER,
ADD COLUMN     "expectedAssetState" "AssetState",
ADD COLUMN     "expectedCondition" "AssetCondition",
ADD COLUMN     "observedAt" TIMESTAMPTZ(3),
ADD COLUMN     "varianceReason" TEXT;

-- CreateIndex
CREATE INDEX "Transfer_itemId_idx" ON "Transfer"("itemId");

-- CreateIndex
CREATE INDEX "Transfer_assetId_idx" ON "Transfer"("assetId");

-- CreateIndex
CREATE INDEX "Transfer_reversesTransferId_idx" ON "Transfer"("reversesTransferId");

-- CreateIndex
CREATE INDEX "Transfer_createdAt_id_idx" ON "Transfer"("createdAt", "id");

-- CreateIndex
CREATE INDEX "StockMovement_occurredAt_id_idx" ON "StockMovement"("occurredAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_reference_key" ON "StockCount"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_replacesId_key" ON "StockCount"("replacesId");

-- CreateIndex
CREATE INDEX "StockCount_reviewedById_idx" ON "StockCount"("reviewedById");

-- CreateIndex
CREATE INDEX "StockCount_status_createdAt_idx" ON "StockCount"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_reversesTransferId_fkey" FOREIGN KEY ("reversesTransferId") REFERENCES "Transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCount" ADD CONSTRAINT "StockCount_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "StockCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION stock_asset_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."locationId", NEW.state, NEW.condition) IS DISTINCT FROM (OLD."locationId", OLD.state, OLD.condition) THEN
    NEW."stockVersion" := OLD."stockVersion" + 1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER asset_stock_version BEFORE UPDATE ON "Asset"
FOR EACH ROW EXECUTE FUNCTION stock_asset_version();

ALTER TABLE "Transfer" ADD CONSTRAINT transfer_posting_shape CHECK (
  "payloadHash" IS NULL OR ("sourceId" <> "destinationId" AND "itemId" IS NOT NULL AND
    (("assetId" IS NULL AND units > 0 AND units IS NOT NULL AND "assetVersion" IS NULL)
      OR ("assetId" IS NOT NULL AND units IS NULL AND "assetVersion" IS NOT NULL)))
);
ALTER TABLE "StockCount" ADD CONSTRAINT count_independent_review
  CHECK ("reviewedById" IS NULL OR "reviewedById" <> "createdById");
