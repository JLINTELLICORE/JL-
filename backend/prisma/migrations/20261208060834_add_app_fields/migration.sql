-- AlterTable
ALTER TABLE "Allocation" ADD COLUMN     "details" JSONB;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "interest" TEXT,
ADD COLUMN     "preferredCallTime" TEXT;

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "details" JSONB;

-- AlterTable
ALTER TABLE "SalesRequest" ADD COLUMN     "details" JSONB;
