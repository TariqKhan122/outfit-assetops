-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "audience" TEXT,
ADD COLUMN     "departmentId" UUID,
ADD COLUMN     "locationId" UUID,
ADD COLUMN     "resourceId" UUID,
ADD COLUMN     "siteId" UUID;

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "correlationId" UUID;

-- CreateTable
CREATE TABLE "ReminderRun" (
    "id" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "bucket" TIMESTAMPTZ(3) NOT NULL,
    "state" TEXT NOT NULL,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "attemptedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "errorCode" TEXT,

    CONSTRAINT "ReminderRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LowStockEpisode" (
    "ruleId" UUID NOT NULL,
    "cycle" UUID NOT NULL,
    "active" BOOLEAN NOT NULL,

    CONSTRAINT "LowStockEpisode_pkey" PRIMARY KEY ("ruleId")
);

-- CreateIndex
CREATE INDEX "ReminderRun_attemptedAt_idx" ON "ReminderRun"("attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderRun_siteId_bucket_key" ON "ReminderRun"("siteId", "bucket");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_id_idx" ON "Notification"("userId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditEvent_correlationId_idx" ON "AuditEvent"("correlationId");

-- AddForeignKey
ALTER TABLE "LowStockEpisode" ADD CONSTRAINT "LowStockEpisode_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "ReorderRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "ReminderRun" ADD CONSTRAINT reminder_run_shape CHECK (
  "createdCount" >= 0 AND (state='SUCCEEDED' AND "errorCode" IS NULL OR state='FAILED' AND "errorCode" IS NOT NULL)
);

UPDATE "Notification" n SET "siteId"=l."siteId","locationId"=l.id,
  "departmentId"=COALESCE(a."issueDepartmentId",e."departmentId"),
  audience='MANAGER',"resourceId"=a.id,payload='{"report":"custody"}'::jsonb
FROM "Assignment" a JOIN "Asset" x ON x.id=a."assetId" JOIN "Employee" e ON e.id=a."employeeId"
JOIN "Location" l ON l.id=COALESCE(a."issueLocationId",x."locationId")
WHERE n.type='CUSTODY_ESCALATION' AND n.payload->>'assignmentId'=a.id::text;
