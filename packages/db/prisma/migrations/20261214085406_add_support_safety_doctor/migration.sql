-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "shareSupportersWithDoctor" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SupportLink" ADD COLUMN     "supportRequestedAt" TIMESTAMP(3);
