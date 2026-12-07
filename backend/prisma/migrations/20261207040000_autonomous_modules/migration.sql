-- AlterEnum: ApplicationStatus
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'SUBMITTED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'WITHDRAWN';

-- AlterEnum: EmailCategory
ALTER TYPE "EmailCategory" ADD VALUE IF NOT EXISTS 'ASSESSMENT_REQUEST';
ALTER TYPE "EmailCategory" ADD VALUE IF NOT EXISTS 'SHORTLISTED';
ALTER TYPE "EmailCategory" ADD VALUE IF NOT EXISTS 'RECRUITER_FOLLOW_UP';
ALTER TYPE "EmailCategory" ADD VALUE IF NOT EXISTS 'ADDITIONAL_INFORMATION';

-- AlterTable: Job
ALTER TABLE "Job"
ADD COLUMN IF NOT EXISTS "descriptionFingerprint" TEXT,
ADD COLUMN IF NOT EXISTS "isExpired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Job_userId_descriptionFingerprint_idx" ON "Job"("userId", "descriptionFingerprint");

-- CreateTable: TailoredResume
CREATE TABLE IF NOT EXISTS "TailoredResume" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "resumeId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "tailoredSummary" TEXT NOT NULL,
    "highlightedSkills" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TailoredResume_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TailoredResume_userId_jobId_key" ON "TailoredResume"("userId", "jobId");
CREATE INDEX IF NOT EXISTS "TailoredResume_userId_resumeId_idx" ON "TailoredResume"("userId", "resumeId");

ALTER TABLE "TailoredResume"
ADD CONSTRAINT "TailoredResume_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TailoredResume"
ADD CONSTRAINT "TailoredResume_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TailoredResume"
ADD CONSTRAINT "TailoredResume_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: Interview
CREATE TABLE IF NOT EXISTS "Interview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "applicationId" TEXT,
    "companyName" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "interviewDate" TEXT,
    "interviewTime" TEXT,
    "timezone" TEXT DEFAULT 'Asia/Kolkata',
    "interviewType" TEXT,
    "meetingLink" TEXT,
    "recruiterName" TEXT,
    "recruiterEmail" TEXT,
    "sourceEmailId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Interview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Interview_userId_createdAt_idx" ON "Interview"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Interview_applicationId_idx" ON "Interview"("applicationId");

ALTER TABLE "Interview"
ADD CONSTRAINT "Interview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Interview"
ADD CONSTRAINT "Interview_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE SET NULL ON UPDATE CASCADE;
