-- Fix: customers saved before the compulsory-field rules have no value in the new columns.
-- A NOT VALID check still runs on every UPDATE, so those old customers could not be changed at all
-- (not even their representative). The next migration puts the same rules back
-- in a way that does not block old customers. No customer data is changed or deleted here.
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_externalId_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_email_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_phone_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_hasCreditCard_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_hasFixedDeposit_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_hasLoan_required";
ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_min6_of_9_fields_check";