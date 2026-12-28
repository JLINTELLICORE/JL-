-- Customer schema change (manager request), applied WITHOUT cleaning existing rows.
-- Existing rows are kept unchanged. Every rule below applies to NEW and CHANGED rows only
-- (NOT VALID). Run the VALIDATE statements in the follow-up section once old rows are fixed.

-- 1. Compulsory flags (nullable in the database so existing rows can stay)
ALTER TABLE "Customer"
  ADD COLUMN "hasCreditCard" BOOLEAN,
  ADD COLUMN "hasFixedDeposit" BOOLEAN,
  ADD COLUMN "hasLoan" BOOLEAN;

-- 2. Optional detail fields (at least 6 of 9 must be filled)
ALTER TABLE "Customer"
  ADD COLUMN "age" INTEGER,
  ADD COLUMN "occupationType" TEXT,
  ADD COLUMN "annualIncome" DOUBLE PRECISION,
  ADD COLUMN "tenureYears" DOUBLE PRECISION,
  ADD COLUMN "creditBureauScore" INTEGER,
  ADD COLUMN "avgBalance" DOUBLE PRECISION,
  ADD COLUMN "fdPageVisits30d" INTEGER,
  ADD COLUMN "salaryAccount" BOOLEAN,
  ADD COLUMN "bureauMaxDpd12m" INTEGER;

-- 3. Compulsory rules for new and changed rows
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_externalId_required" CHECK ("externalId" IS NOT NULL) NOT VALID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_email_required" CHECK ("email" IS NOT NULL) NOT VALID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_phone_required" CHECK ("phone" IS NOT NULL) NOT VALID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_hasCreditCard_required" CHECK ("hasCreditCard" IS NOT NULL) NOT VALID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_hasFixedDeposit_required" CHECK ("hasFixedDeposit" IS NOT NULL) NOT VALID;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_hasLoan_required" CHECK ("hasLoan" IS NOT NULL) NOT VALID;

-- 4. "At least 6 of the 9 optional fields filled" for new and changed rows
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_min6_of_9_fields_check" CHECK (
  ("age" IS NOT NULL)::int
  + ("occupationType" IS NOT NULL)::int
  + ("annualIncome" IS NOT NULL)::int
  + ("tenureYears" IS NOT NULL)::int
  + ("creditBureauScore" IS NOT NULL)::int
  + ("avgBalance" IS NOT NULL)::int
  + ("fdPageVisits30d" IS NOT NULL)::int
  + ("salaryAccount" IS NOT NULL)::int
  + ("bureauMaxDpd12m" IS NOT NULL)::int
  >= 6
) NOT VALID;

-- FOLLOW-UP (run later, only after the old rows are fixed; not part of this migration):
-- SELECT count(*) FROM "Customer" WHERE "externalId" IS NULL OR email IS NULL OR phone IS NULL
--   OR "hasCreditCard" IS NULL OR "hasFixedDeposit" IS NULL OR "hasLoan" IS NULL;   -- must be 0
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_email_required";
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_phone_required";
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_hasCreditCard_required";
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_hasFixedDeposit_required";
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_hasLoan_required";
-- ALTER TABLE "Customer" VALIDATE CONSTRAINT "Customer_min6_of_9_fields_check";