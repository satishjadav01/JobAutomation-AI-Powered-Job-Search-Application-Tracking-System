-- AlterTable
ALTER TABLE "Resume" ADD COLUMN IF NOT EXISTS "fileBytes" BYTEA;

-- AlterTable
ALTER TABLE "Application"
  ADD COLUMN IF NOT EXISTS "recruiterEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "outreachSubject" TEXT,
  ADD COLUMN IF NOT EXISTS "outreachBody" TEXT;
