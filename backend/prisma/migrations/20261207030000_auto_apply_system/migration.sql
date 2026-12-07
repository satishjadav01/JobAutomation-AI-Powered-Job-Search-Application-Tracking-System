-- AlterEnum
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'DISCOVERED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'MATCHED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'APPLYING';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'NEEDS_ATTENTION';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'SHORTLISTED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'OFFER';

-- AlterTable: UserProfile
ALTER TABLE "UserProfile"
ADD COLUMN IF NOT EXISTS "phone" TEXT,
ADD COLUMN IF NOT EXISTS "experienceYears" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "education" TEXT,
ADD COLUMN IF NOT EXISTS "noticePeriod" TEXT,
ADD COLUMN IF NOT EXISTS "currentSalary" INTEGER;

-- AlterTable: Application
ALTER TABLE "Application"
ADD COLUMN IF NOT EXISTS "applicationSource" TEXT,
ADD COLUMN IF NOT EXISTS "matchScore" INTEGER,
ADD COLUMN IF NOT EXISTS "confirmationRef" TEXT;

-- AlterTable: AutomationSetting
ALTER TABLE "AutomationSetting"
ADD COLUMN IF NOT EXISTS "autoApplyEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "preferredLocations" TEXT[] NOT NULL DEFAULT ARRAY['Surat', 'Ahmedabad', 'Gujarat', 'India', 'Remote', 'Hybrid', 'Onsite']::TEXT[],
ADD COLUMN IF NOT EXISTS "preferredRoles" TEXT[] NOT NULL DEFAULT ARRAY['React.js Developer', 'Next.js Developer', 'Node.js Developer', 'MERN Stack Developer', 'Full Stack Developer', 'Frontend Developer', 'Junior Software Engineer']::TEXT[],
ADD COLUMN IF NOT EXISTS "primaryResumeId" TEXT,
ALTER COLUMN "minMatchScore" SET DEFAULT 75;
