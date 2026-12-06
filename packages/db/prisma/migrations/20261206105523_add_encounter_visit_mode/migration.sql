-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN     "anamnesisUpdate" TEXT,
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "workspace" JSONB;
