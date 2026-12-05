-- AlterTable
ALTER TABLE "Medication" ADD COLUMN     "depotNoticeFor" DATE,
ADD COLUMN     "form" TEXT NOT NULL DEFAULT 'oral',
ADD COLUMN     "intervalDays" INTEGER,
ADD COLUMN     "nextDoseOn" DATE;
