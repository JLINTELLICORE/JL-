-- Product routing: remember which reps existed at the last allocation run,
-- so that adding a new rep does not re-deal the customers of the existing reps.
ALTER TABLE "AllocationSetting" ADD COLUMN "lastKnownReps" JSONB;

-- Reps that exist today (before Sales Representative 3 and 4 are added).
UPDATE "AllocationSetting" SET "lastKnownReps" = '["S001","S002"]'::jsonb WHERE "id" = 'default';