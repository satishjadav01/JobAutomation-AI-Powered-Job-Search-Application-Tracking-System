-- Create new enum type with all 9 application statuses and migrate existing rows safely
CREATE TYPE "ApplicationStatus_new" AS ENUM (
  'SAVED',
  'READY_TO_APPLY',
  'PENDING_APPROVAL',
  'APPLIED',
  'UNDER_REVIEW',
  'INTERVIEW',
  'REJECTED',
  'SELECTED',
  'FAILED'
);

ALTER TABLE "Application" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "Application"
  ALTER COLUMN "status" TYPE "ApplicationStatus_new"
  USING (
    CASE "status"::text
      WHEN 'DRAFT' THEN 'SAVED'::"ApplicationStatus_new"
      WHEN 'PENDING' THEN 'PENDING_APPROVAL'::"ApplicationStatus_new"
      WHEN 'SUCCESSFUL' THEN 'SELECTED'::"ApplicationStatus_new"
      WHEN 'INTERVIEW' THEN 'INTERVIEW'::"ApplicationStatus_new"
      WHEN 'REJECTED' THEN 'REJECTED'::"ApplicationStatus_new"
      ELSE 'PENDING_APPROVAL'::"ApplicationStatus_new"
    END
  );

DROP TYPE "ApplicationStatus";
ALTER TYPE "ApplicationStatus_new" RENAME TO "ApplicationStatus";

ALTER TABLE "Application" ALTER COLUMN "status" SET DEFAULT 'PENDING_APPROVAL';

ALTER TABLE "Application"
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "approvedByUser" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "companyName" TEXT,
  ADD COLUMN "failureReason" TEXT,
  ADD COLUMN "jobTitle" TEXT,
  ADD COLUMN "jobUrl" TEXT,
  ADD COLUMN "submissionChannel" TEXT,
  ADD COLUMN "submissionConfirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "submissionConfirmedAt" TIMESTAMP(3);

-- Backfill companyName, jobTitle, and jobUrl from related Job and Company tables
UPDATE "Application" AS a
SET
  "jobTitle" = j."title",
  "jobUrl" = j."sourceUrl",
  "companyName" = c."name"
FROM "Job" AS j
JOIN "Company" AS c ON j."companyId" = c."id"
WHERE a."jobId" = j."id";
