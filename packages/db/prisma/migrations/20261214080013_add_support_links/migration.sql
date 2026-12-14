-- CreateTable
CREATE TABLE "SupportLink" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "supporterTelegramId" TEXT,
    "supporterName" TEXT,
    "supporterUsername" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'signal',
    "status" TEXT NOT NULL DEFAULT 'invited',
    "inviteTokenHash" TEXT,
    "inviteExpiresAt" TIMESTAMP(3),
    "consentAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupportLink_inviteTokenHash_key" ON "SupportLink"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "SupportLink_patientId_idx" ON "SupportLink"("patientId");

-- CreateIndex
CREATE INDEX "SupportLink_supporterTelegramId_idx" ON "SupportLink"("supporterTelegramId");

-- AddForeignKey
ALTER TABLE "SupportLink" ADD CONSTRAINT "SupportLink_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
