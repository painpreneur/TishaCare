-- AlterTable
ALTER TABLE "SupportLink" ADD COLUMN     "alertLowMood" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "alertLowMoodSentAt" TIMESTAMP(3),
ADD COLUMN     "alertMissedMeds" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "alertMissedMedsSentAt" TIMESTAMP(3),
ADD COLUMN     "alertNoCheckinDays" INTEGER,
ADD COLUMN     "alertNoCheckinSentAt" TIMESTAMP(3);
