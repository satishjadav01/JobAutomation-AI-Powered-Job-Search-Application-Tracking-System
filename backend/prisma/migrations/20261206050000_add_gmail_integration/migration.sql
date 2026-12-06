-- CreateEnum
CREATE TYPE "EmailCategory" AS ENUM ('APPLICATION_CONFIRMATION', 'INTERVIEW_INVITATION', 'ASSESSMENT', 'REJECTION', 'OFFER_LETTER', 'OTHER');

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "autoUpdatedStatus" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "category" "EmailCategory" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "externalMessageId" TEXT,
ADD COLUMN     "matchConfidence" DOUBLE PRECISION,
ADD COLUMN     "replyApproved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "replySent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "replySentAt" TIMESTAMP(3),
ADD COLUMN     "suggestedReply" TEXT,
ADD COLUMN     "threadId" TEXT;

-- CreateTable
CREATE TABLE "GmailConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gmailAddress" TEXT,
    "encryptedAccessToken" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT,
    "scope" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GmailConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GmailConnection_userId_key" ON "GmailConnection"("userId");

-- CreateIndex
CREATE INDEX "EmailMessage_userId_category_idx" ON "EmailMessage"("userId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_userId_externalMessageId_key" ON "EmailMessage"("userId", "externalMessageId");

-- AddForeignKey
ALTER TABLE "GmailConnection" ADD CONSTRAINT "GmailConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
