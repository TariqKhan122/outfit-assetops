INSERT INTO "Role" ("id", "code") VALUES (gen_random_uuid(), 'HR');
CREATE TYPE "RequestPriority" AS ENUM ('STANDARD', 'HIGH', 'URGENT');
ALTER TABLE "EmployeeRequest"
  ADD COLUMN "priority" "RequestPriority" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "notes" TEXT,
  ADD CONSTRAINT "employee_request_notes_length" CHECK (char_length("notes") BETWEEN 1 AND 1000);

