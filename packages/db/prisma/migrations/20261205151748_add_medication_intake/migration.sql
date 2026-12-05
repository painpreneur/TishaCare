-- AlterTable
ALTER TABLE "Medication" ADD COLUMN     "times" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "medReminderDiscreet" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Europe/Moscow';

-- CreateTable
CREATE TABLE "MedicationIntake" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "sentAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "snoozedUntil" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "source" TEXT,
    "tgMessageId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationIntake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MedicationIntake_patientId_scheduledFor_idx" ON "MedicationIntake"("patientId", "scheduledFor");

-- CreateIndex
CREATE INDEX "MedicationIntake_status_scheduledFor_idx" ON "MedicationIntake"("status", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationIntake_medicationId_scheduledFor_key" ON "MedicationIntake"("medicationId", "scheduledFor");

-- AddForeignKey
ALTER TABLE "MedicationIntake" ADD CONSTRAINT "MedicationIntake_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationIntake" ADD CONSTRAINT "MedicationIntake_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
