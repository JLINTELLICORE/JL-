-- Dynamic allocation: manager locks, richer allocation history, configurable threshold,
-- and DATABASE-LEVEL protection for callback / locked customers.

-- AlterTable
ALTER TABLE "Customer"
  ADD COLUMN "isLocked"   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lockedById" TEXT,
  ADD COLUMN "lockedAt"   TIMESTAMP(3),
  ADD COLUMN "lockReason" TEXT;

-- AlterTable
ALTER TABLE "Allocation"
  ADD COLUMN "changedById" TEXT,
  ADD COLUMN "trigger"     TEXT,
  ADD COLUMN "isManual"    BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AllocationSetting" (
  "id"                TEXT NOT NULL DEFAULT 'default',
  "threshold"         INTEGER NOT NULL DEFAULT 30,
  "lastAvailableReps" JSONB,
  "lastRunAt"         TIMESTAMP(3),
  "updatedById"       TEXT,
  "updatedAt"         TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AllocationSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AllocationSetting_threshold_check" CHECK ("threshold" BETWEEN 1 AND 500)
);

INSERT INTO "AllocationSetting" ("id", "threshold", "updatedAt") VALUES ('default', 30, CURRENT_TIMESTAMP);

-- CreateIndex
CREATE INDEX "Allocation_customerId_idx" ON "Allocation"("customerId");
CREATE INDEX "Allocation_createdAt_idx"  ON "Allocation"("createdAt");
CREATE INDEX "Customer_assignedToId_idx" ON "Customer"("assignedToId");

-- ---------------------------------------------------------------------------
-- Ownership protection trigger.
--
-- A customer's owner ("assignedToId") may not change when
--   * the customer has an OPEN customer-callback follow-up, or
--   * the customer is manually locked,
-- unless the transaction explicitly opts in with
--   SET LOCAL app.alloc_override = 'manual'    (manager transfer: may move locked, never callback)
--   SET LOCAL app.alloc_override = 'callback'  (manager-approved callback reassignment)
-- The automatic allocator and the browser sync endpoints never set this,
-- so they cannot move protected customers even if application code is wrong.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION crm_open_callback(cust_id TEXT) RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM "FollowUp" f
    WHERE f."customerId" = cust_id
      AND COALESCE(f."details"->>'isCustomerCallback', 'false') = 'true'
      AND f."status" <> 'Completed'
      AND COALESCE(f."details"->>'callbackStatus', 'Pending')
          NOT IN ('Completed', 'Missed', 'Customer Unavailable')
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION crm_guard_customer_owner() RETURNS TRIGGER AS $$
DECLARE
  override TEXT := COALESCE(current_setting('app.alloc_override', true), '');
BEGIN
  IF NEW."assignedToId" IS NOT DISTINCT FROM OLD."assignedToId" THEN
    RETURN NEW;
  END IF;

  IF crm_open_callback(OLD."id") AND override <> 'callback' THEN
    RAISE EXCEPTION 'CALLBACK_PROTECTED: customer % has an open callback and cannot be reallocated', OLD."id"
      USING ERRCODE = 'P0001';
  END IF;

  IF OLD."isLocked" AND override NOT IN ('manual', 'callback') THEN
    RAISE EXCEPTION 'LOCKED_PROTECTED: customer % is manually locked and cannot be reallocated automatically', OLD."id"
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Customer_guard_owner"
  BEFORE UPDATE OF "assignedToId" ON "Customer"
  FOR EACH ROW EXECUTE FUNCTION crm_guard_customer_owner();