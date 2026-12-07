-- AlterTable: Job
ALTER TABLE "Job"
ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'India';

-- AlterTable: JobSyncLog
ALTER TABLE "JobSyncLog"
ADD COLUMN IF NOT EXISTS "jobsUpdated" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "failedSources" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "durationMs" INTEGER,
ADD COLUMN IF NOT EXISTS "sourceBreakdown" JSONB;

-- AlterTable: JobMatch
ALTER TABLE "JobMatch"
ADD COLUMN IF NOT EXISTS "eligibilityStatus" TEXT DEFAULT 'ELIGIBLE',
ADD COLUMN IF NOT EXISTS "experienceCompatible" BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS "locationCompatible" BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS "salaryCompatible" BOOLEAN DEFAULT true;

-- AlterTable: AutomationSetting
ALTER TABLE "AutomationSetting"
ADD COLUMN IF NOT EXISTS "preferredCountries" TEXT[] NOT NULL DEFAULT ARRAY['India', 'Worldwide']::TEXT[],
ADD COLUMN IF NOT EXISTS "employmentTypes" TEXT[] NOT NULL DEFAULT ARRAY['Full-time']::TEXT[],
ADD COLUMN IF NOT EXISTS "postingDateRange" TEXT NOT NULL DEFAULT '30d',
ADD COLUMN IF NOT EXISTS "allowedSources" TEXT[] NOT NULL DEFAULT ARRAY['Adzuna', 'Greenhouse', 'Lever', 'Ashby', 'Remotive', 'Arbeitnow']::TEXT[],
ADD COLUMN IF NOT EXISTS "syncIntervalMinutes" INTEGER NOT NULL DEFAULT 30;

