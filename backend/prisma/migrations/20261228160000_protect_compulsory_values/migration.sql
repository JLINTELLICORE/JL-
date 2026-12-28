-- The same schema rules as before (schema.prisma is not changed):
--   * email, phone, hasCreditCard, hasFixedDeposit, hasLoan are compulsory
--   * at least 6 of the 9 detail fields must be filled
-- They are enforced for every NEW customer, and whenever these values are changed.
-- An old customer with empty values can still get a new representative, a call result, etc.
CREATE OR REPLACE FUNCTION crm_check_customer_fields() RETURNS TRIGGER AS $$
DECLARE
  filled INT := num_nonnulls(NEW."age", NEW."occupationType", NEW."annualIncome", NEW."tenureYears",
    NEW."creditBureauScore", NEW."avgBalance", NEW."fdPageVisits30d", NEW."salaryAccount", NEW."bureauMaxDpd12m");
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF num_nulls(NEW."externalId", NEW."email", NEW."phone", NEW."hasCreditCard", NEW."hasFixedDeposit", NEW."hasLoan") > 0 THEN
      RAISE EXCEPTION 'CUSTOMER_COMPULSORY: customer % has an empty compulsory value', NEW."id" USING ERRCODE = '23514';
    END IF;
    IF filled < 6 THEN
      RAISE EXCEPTION 'CUSTOMER_MIN_6: customer % has only % of the 9 detail fields, at least 6 are needed', NEW."id", filled USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: a compulsory value that is there can never be removed.
  IF (OLD."externalId" IS NOT NULL AND NEW."externalId" IS NULL)
    OR (OLD."email" IS NOT NULL AND NEW."email" IS NULL)
    OR (OLD."phone" IS NOT NULL AND NEW."phone" IS NULL)
    OR (OLD."hasCreditCard" IS NOT NULL AND NEW."hasCreditCard" IS NULL)
    OR (OLD."hasFixedDeposit" IS NOT NULL AND NEW."hasFixedDeposit" IS NULL)
    OR (OLD."hasLoan" IS NOT NULL AND NEW."hasLoan" IS NULL) THEN
    RAISE EXCEPTION 'CUSTOMER_COMPULSORY: a compulsory value of customer % cannot be removed', NEW."id" USING ERRCODE = '23514';
  END IF;
  IF filled < 6 AND filled < num_nonnulls(OLD."age", OLD."occupationType", OLD."annualIncome", OLD."tenureYears",
    OLD."creditBureauScore", OLD."avgBalance", OLD."fdPageVisits30d", OLD."salaryAccount", OLD."bureauMaxDpd12m") THEN
    RAISE EXCEPTION 'CUSTOMER_MIN_6: customer % needs at least 6 of the 9 detail fields', NEW."id" USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "Customer_check_fields" ON "Customer";
CREATE TRIGGER "Customer_check_fields"
  BEFORE INSERT OR UPDATE ON "Customer"
  FOR EACH ROW EXECUTE FUNCTION crm_check_customer_fields();