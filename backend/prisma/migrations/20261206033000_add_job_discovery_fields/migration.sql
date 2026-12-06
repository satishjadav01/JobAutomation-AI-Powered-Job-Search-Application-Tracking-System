-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "experienceMinYears" DOUBLE PRECISION,
ADD COLUMN     "experienceRequired" TEXT,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "DiscoveryRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "triggerType" TEXT NOT NULL DEFAULT 'MANUAL',
    "totalFetched" INTEGER NOT NULL DEFAULT 0,
    "newJobsInserted" INTEGER NOT NULL DEFAULT 0,
    "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0,
    "last24HoursCount" INTEGER NOT NULL DEFAULT 0,
    "sourceStatuses" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscoveryRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiscoveryRun_userId_createdAt_idx" ON "DiscoveryRun"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Job_userId_postedAt_idx" ON "Job"("userId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Job_userId_source_externalId_key" ON "Job"("userId", "source", "externalId");

-- AddForeignKey
ALTER TABLE "DiscoveryRun" ADD CONSTRAINT "DiscoveryRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
