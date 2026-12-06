-- AlterTable
ALTER TABLE "Medication" ADD COLUMN     "titrationNoticeFor" DATE,
ADD COLUMN     "titrationSteps" JSONB;
