-- CreateEnum
CREATE TYPE "AttachmentPurpose" AS ENUM ('INVOICE', 'DELIVERY_NOTE');

-- CreateEnum
CREATE TYPE "ReceiptCorrectionKind" AS ENUM ('REVERSAL', 'VENDOR_RETURN');

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "desiredOn" DATE,
ADD COLUMN     "revisionOfId" UUID,
ADD COLUMN     "submittedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "PurchaseRequestLine" ADD COLUMN     "estimate" DECIMAL(18,4);

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "createdById" UUID,
ADD COLUMN     "departmentId" UUID,
ADD COLUMN     "exceptionReason" TEXT,
ADD COLUMN     "issuedAt" TIMESTAMPTZ(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "revisionOfId" UUID;

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "payloadHash" CHAR(64);

-- AlterTable
ALTER TABLE "ReceiptLine" ADD COLUMN     "condition" "AssetCondition",
ADD COLUMN     "discrepancyReason" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "receiptCorrectionLineId" UUID;

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "contents" BYTEA,
ADD COLUMN     "digest" CHAR(64),
ADD COLUMN     "purpose" "AttachmentPurpose",
ADD COLUMN     "retainUntil" TIMESTAMPTZ(3),
ADD COLUMN     "scanAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ReceiptCorrection" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "recordedById" UUID NOT NULL,
    "operationKey" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "ReceiptCorrectionKind" NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceiptCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptCorrectionLine" (
    "id" UUID NOT NULL,
    "correctionId" UUID NOT NULL,
    "receiptLineId" UUID NOT NULL,
    "accepted" INTEGER NOT NULL,
    "quarantined" INTEGER NOT NULL,
    "rejected" INTEGER NOT NULL,
    "assetIds" UUID[],

    CONSTRAINT "ReceiptCorrectionLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptCorrection_operationKey_key" ON "ReceiptCorrection"("operationKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptCorrection_reference_key" ON "ReceiptCorrection"("reference");

-- CreateIndex
CREATE INDEX "ReceiptCorrection_receiptId_recordedAt_idx" ON "ReceiptCorrection"("receiptId", "recordedAt");

-- CreateIndex
CREATE INDEX "ReceiptCorrection_recordedById_idx" ON "ReceiptCorrection"("recordedById");

-- CreateIndex
CREATE INDEX "ReceiptCorrectionLine_receiptLineId_idx" ON "ReceiptCorrectionLine"("receiptLineId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptCorrectionLine_correctionId_receiptLineId_key" ON "ReceiptCorrectionLine"("correctionId", "receiptLineId");

-- CreateIndex
CREATE INDEX "PurchaseRequest_revisionOfId_idx" ON "PurchaseRequest"("revisionOfId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_departmentId_siteId_idx" ON "PurchaseOrder"("departmentId", "siteId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_createdById_idx" ON "PurchaseOrder"("createdById");

-- CreateIndex
CREATE INDEX "PurchaseOrder_revisionOfId_idx" ON "PurchaseOrder"("revisionOfId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_receiptCorrectionLineId_key" ON "StockMovement"("receiptCorrectionLineId");

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_revisionOfId_fkey" FOREIGN KEY ("revisionOfId") REFERENCES "PurchaseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_departmentId_siteId_fkey" FOREIGN KEY ("departmentId", "siteId") REFERENCES "Department"("id", "siteId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_revisionOfId_fkey" FOREIGN KEY ("revisionOfId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_receiptCorrectionLineId_fkey" FOREIGN KEY ("receiptCorrectionLineId") REFERENCES "ReceiptCorrectionLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCorrection" ADD CONSTRAINT "ReceiptCorrection_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCorrection" ADD CONSTRAINT "ReceiptCorrection_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCorrectionLine" ADD CONSTRAINT "ReceiptCorrectionLine_correctionId_fkey" FOREIGN KEY ("correctionId") REFERENCES "ReceiptCorrection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCorrectionLine" ADD CONSTRAINT "ReceiptCorrectionLine_receiptLineId_fkey" FOREIGN KEY ("receiptLineId") REFERENCES "ReceiptLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PurchaseRequestLine" ADD CONSTRAINT "purchase_request_estimate_nonnegative" CHECK (estimate >= 0);
ALTER TABLE "ReceiptCorrectionLine" ADD CONSTRAINT "receipt_correction_positive_quantities" CHECK (
  accepted >= 0 AND quarantined >= 0 AND rejected >= 0 AND accepted::bigint + quarantined + rejected > 0
);
ALTER TABLE "Attachment" ADD CONSTRAINT "attachment_length_matches_payload" CHECK (
  contents IS NULL OR (octet_length(contents) = bytes AND bytes <= 5242880 AND digest IS NOT NULL)
);

CREATE FUNCTION guard_receipt_quantity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  purchase_id uuid;
  line_limit integer;
  existing_units bigint;
  compensated_units bigint;
BEGIN
  SELECT o.id, p.ordered - p.cancelled INTO purchase_id, line_limit
  FROM "PurchaseOrderLine" p
  JOIN "PurchaseOrder" o ON o.id = p."orderId"
  JOIN "Receipt" r ON r.id = NEW."receiptId" AND r."orderId" = o.id AND r."locationId" = p."destinationId"
  WHERE p.id = NEW."orderLineId" AND o.status IN ('ISSUED', 'PARTIALLY_RECEIVED')
  FOR UPDATE OF o;

  IF purchase_id IS NULL THEN
    RAISE EXCEPTION 'Receipt requires an open order line at its destination' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(l.accepted::bigint + l.quarantined),0) INTO existing_units
  FROM "ReceiptLine" l WHERE l."orderLineId" = NEW."orderLineId";
  SELECT COALESCE(sum(c.accepted::bigint + c.quarantined),0) INTO compensated_units
  FROM "ReceiptCorrectionLine" c JOIN "ReceiptLine" l ON l.id = c."receiptLineId"
  WHERE l."orderLineId" = NEW."orderLineId";
  IF existing_units - compensated_units + NEW.accepted::bigint + NEW.quarantined + NEW.rejected > line_limit THEN
    RAISE EXCEPTION 'Receipt exceeds outstanding ordered quantity' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "receipt_line_quantity_guard" BEFORE INSERT ON "ReceiptLine"
  FOR EACH ROW EXECUTE FUNCTION guard_receipt_quantity();
CREATE TRIGGER "receipt_append_only" BEFORE UPDATE OR DELETE ON "Receipt"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
CREATE TRIGGER "receipt_line_append_only" BEFORE UPDATE OR DELETE ON "ReceiptLine"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
CREATE TRIGGER "receipt_correction_append_only" BEFORE UPDATE OR DELETE ON "ReceiptCorrection"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();
CREATE TRIGGER "receipt_correction_line_append_only" BEFORE UPDATE OR DELETE ON "ReceiptCorrectionLine"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_record();

CREATE FUNCTION guard_receipt_correction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original "ReceiptLine"%ROWTYPE;
  total_accepted bigint;
  total_quarantined bigint;
  total_rejected bigint;
BEGIN
  SELECT l.* INTO original FROM "ReceiptLine" l
  JOIN "ReceiptCorrection" c ON c.id = NEW."correctionId" AND c."receiptId" = l."receiptId"
  JOIN "Receipt" r ON r.id = l."receiptId" AND r."postedById" <> c."recordedById"
  JOIN "PurchaseOrder" o ON o.id = r."orderId"
  WHERE l.id = NEW."receiptLineId" FOR UPDATE OF o;
  IF original.id IS NULL THEN
    RAISE EXCEPTION 'Correction must reference the original receipt and have an independent author' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(accepted),0), COALESCE(sum(quarantined),0), COALESCE(sum(rejected),0)
    INTO total_accepted,total_quarantined,total_rejected
  FROM "ReceiptCorrectionLine" WHERE "receiptLineId" = NEW."receiptLineId";
  IF total_accepted + NEW.accepted > original.accepted OR total_quarantined + NEW.quarantined > original.quarantined OR total_rejected + NEW.rejected > original.rejected THEN
    RAISE EXCEPTION 'Correction exceeds original receipt quantities' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "receipt_correction_quantity_guard" BEFORE INSERT ON "ReceiptCorrectionLine"
  FOR EACH ROW EXECUTE FUNCTION guard_receipt_correction();
