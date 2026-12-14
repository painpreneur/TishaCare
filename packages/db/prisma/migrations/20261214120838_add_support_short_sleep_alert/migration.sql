-- AlterTable
ALTER TABLE "SupportLink" ADD COLUMN     "alertShortSleep" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "alertShortSleepSentAt" TIMESTAMP(3);
