-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "coverLetter" TEXT,
ADD COLUMN     "screeningAnswers" JSONB;

-- AlterTable
ALTER TABLE "JobMatch" ADD COLUMN     "analysisMode" TEXT,
ADD COLUMN     "commonAnswers" JSONB,
ADD COLUMN     "coverLetter" TEXT;

-- AlterTable
ALTER TABLE "Resume" ADD COLUMN     "analysisMode" TEXT,
ADD COLUMN     "analyzedAt" TIMESTAMP(3),
ADD COLUMN     "experienceLabel" TEXT,
ADD COLUMN     "experienceYears" DOUBLE PRECISION,
ADD COLUMN     "extractedSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "extractedText" TEXT,
ADD COLUMN     "fileSizeBytes" INTEGER,
ADD COLUMN     "fileType" TEXT NOT NULL DEFAULT 'MANUAL';
