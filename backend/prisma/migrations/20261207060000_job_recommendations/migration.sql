-- CreateTable: JobRecommendation
CREATE TABLE IF NOT EXISTS "JobRecommendation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "resumeId" TEXT,
    "score" INTEGER NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'BEST_MATCH',
    "explanation" TEXT NOT NULL,
    "matchedSkills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "missingSkills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isSaved" BOOLEAN NOT NULL DEFAULT false,
    "isDismissed" BOOLEAN NOT NULL DEFAULT false,
    "clickedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobRecommendation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "JobRecommendation_userId_jobId_key" ON "JobRecommendation"("userId", "jobId");
CREATE INDEX IF NOT EXISTS "JobRecommendation_userId_score_idx" ON "JobRecommendation"("userId", "score");
CREATE INDEX IF NOT EXISTS "JobRecommendation_userId_category_idx" ON "JobRecommendation"("userId", "category");
CREATE INDEX IF NOT EXISTS "JobRecommendation_userId_isDismissed_idx" ON "JobRecommendation"("userId", "isDismissed");

ALTER TABLE "JobRecommendation"
ADD CONSTRAINT "JobRecommendation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "JobRecommendation"
ADD CONSTRAINT "JobRecommendation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
