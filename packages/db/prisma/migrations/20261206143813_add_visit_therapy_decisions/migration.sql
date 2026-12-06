-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN     "therapy" TEXT;

-- CreateTable
CREATE TABLE "MedicationChange" (
    "id" TEXT NOT NULL,
    "medicationId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicationChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MedicationChange_medicationId_idx" ON "MedicationChange"("medicationId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationChange_encounterId_key_key" ON "MedicationChange"("encounterId", "key");

-- AddForeignKey
ALTER TABLE "MedicationChange" ADD CONSTRAINT "MedicationChange_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicationChange" ADD CONSTRAINT "MedicationChange_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
