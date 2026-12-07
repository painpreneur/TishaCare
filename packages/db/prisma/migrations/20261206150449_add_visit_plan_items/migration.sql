-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN     "resources" TEXT,
ADD COLUMN     "somatic" TEXT;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "resources" TEXT;

-- CreateTable
CREATE TABLE "PlanItem" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "who" TEXT NOT NULL,
    "ref" TEXT,
    "dueOn" DATE,
    "origin" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "result" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedInEncounterId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanItem_patientId_status_idx" ON "PlanItem"("patientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlanItem_encounterId_key_key" ON "PlanItem"("encounterId", "key");

-- AddForeignKey
ALTER TABLE "PlanItem" ADD CONSTRAINT "PlanItem_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanItem" ADD CONSTRAINT "PlanItem_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
