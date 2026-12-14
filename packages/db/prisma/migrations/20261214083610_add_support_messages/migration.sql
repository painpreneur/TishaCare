-- AlterTable
ALTER TABLE "SupportLink" ADD COLUMN     "messagesEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "preset" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    "thankedAt" TIMESTAMP(3),

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportMessage_linkId_createdAt_idx" ON "SupportMessage"("linkId", "createdAt");

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "SupportLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
