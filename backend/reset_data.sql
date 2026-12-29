-- =====================================================================
-- Propensity CRM: clear all operational data, keep logins and settings
-- KEPT:    "User" (logins, passwords, roles), "_prisma_migrations",
--          "AllocationSetting" (threshold only; run stats are reset below)
-- CLEARED: customers and everything that hangs off them, call logs,
--          follow-ups, allocations, AI history, requests, pipelines,
--          upload batches, change history, leave requests,
--          notifications, activity logs
-- Run a database backup first (see the steps in the reply).
-- =====================================================================

BEGIN;

-- Before counts (for your records; shown in the output)
SELECT 'User' AS tbl, COUNT(*) AS rows_before FROM "User"
UNION ALL SELECT 'Customer', COUNT(*) FROM "Customer"
UNION ALL SELECT 'Allocation', COUNT(*) FROM "Allocation"
UNION ALL SELECT 'FollowUp', COUNT(*) FROM "FollowUp"
UNION ALL SELECT 'CallLog', COUNT(*) FROM "CallLog"
UNION ALL SELECT 'AIHistory', COUNT(*) FROM "AIHistory"
UNION ALL SELECT 'SalesRequest', COUNT(*) FROM "SalesRequest"
UNION ALL SELECT 'Pipeline', COUNT(*) FROM "Pipeline"
UNION ALL SELECT 'CustomerChange', COUNT(*) FROM "CustomerChange"
UNION ALL SELECT 'UploadBatch', COUNT(*) FROM "UploadBatch"
UNION ALL SELECT 'LeaveRequest', COUNT(*) FROM "LeaveRequest"
UNION ALL SELECT 'Notification', COUNT(*) FROM "Notification"
UNION ALL SELECT 'ActivityLog', COUNT(*) FROM "ActivityLog";

-- One statement, so the foreign keys between these tables are satisfied together.
-- TRUNCATE does not fire the row-level customer triggers, so the
-- compulsory-field and callback/lock protections do not block the wipe.
-- "User" is deliberately NOT listed.
TRUNCATE TABLE
  "CustomerChange",
  "CallLog",
  "FollowUp",
  "Allocation",
  "AIHistory",
  "SalesRequest",
  "Pipeline",
  "Customer",
  "UploadBatch",
  "LeaveRequest",
  "Notification",
  "ActivityLog";

-- Reset run statistics so the next allocation run starts fresh.
-- The threshold setting is kept. Set lastKnownReps to NULL: the allocator
-- will treat the next run as a first run.
UPDATE "AllocationSetting"
   SET "lastAvailableReps" = NULL,
       "lastKnownReps"     = NULL,
       "lastRunAt"         = NULL
 WHERE "id" = 'default';

-- After counts: every operational table should be 0, User unchanged
SELECT 'User' AS tbl, COUNT(*) AS rows_after FROM "User"
UNION ALL SELECT 'Customer', COUNT(*) FROM "Customer"
UNION ALL SELECT 'Allocation', COUNT(*) FROM "Allocation"
UNION ALL SELECT 'FollowUp', COUNT(*) FROM "FollowUp"
UNION ALL SELECT 'CallLog', COUNT(*) FROM "CallLog"
UNION ALL SELECT 'AIHistory', COUNT(*) FROM "AIHistory"
UNION ALL SELECT 'SalesRequest', COUNT(*) FROM "SalesRequest"
UNION ALL SELECT 'Pipeline', COUNT(*) FROM "Pipeline"
UNION ALL SELECT 'CustomerChange', COUNT(*) FROM "CustomerChange"
UNION ALL SELECT 'UploadBatch', COUNT(*) FROM "UploadBatch"
UNION ALL SELECT 'LeaveRequest', COUNT(*) FROM "LeaveRequest"
UNION ALL SELECT 'Notification', COUNT(*) FROM "Notification"
UNION ALL SELECT 'ActivityLog', COUNT(*) FROM "ActivityLog";

COMMIT;