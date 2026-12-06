import fs from "node:fs/promises";
import { prisma } from "../../lib/prisma";
import type { EmailAttachmentPayload } from "../gmail/imap-smtp";

export interface ResumeAttachmentSource {
  id?: string;
  fileName: string;
  fileType: string;
  fileBytes?: Uint8Array | Buffer | null;
  storagePath?: string | null;
}

export function getResumeContentType(fileType: string): string {
  if (fileType === "PDF") return "application/pdf";
  if (fileType === "DOCX") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return "application/octet-stream";
}

/**
 * Loads resume binary attachment preferring persistent PostgreSQL Bytes
 * (survives ephemeral cloud container restarts) with disk fallback.
 */
export async function resolveResumeAttachment(
  resume: ResumeAttachmentSource | null | undefined
): Promise<EmailAttachmentPayload | undefined> {
  if (!resume) return undefined;

  if (resume.fileBytes && resume.fileBytes.length > 0) {
    return {
      filename: resume.fileName,
      content: Buffer.from(resume.fileBytes),
      contentType: getResumeContentType(resume.fileType),
    };
  }

  if (resume.storagePath) {
    try {
      const content = await fs.readFile(resume.storagePath);
      return {
        filename: resume.fileName,
        content,
        contentType: getResumeContentType(resume.fileType),
      };
    } catch {
      return undefined;
    }
  }

  return undefined;
}

export async function loadUserResumeAttachment(
  userId: string,
  resumeId?: string | null
): Promise<{
  resume: {
    id: string;
    title: string;
    fileName: string;
    fileType: string;
  };
  attachment?: EmailAttachmentPayload;
} | null> {
  const resume = resumeId
    ? await prisma.resume.findFirst({
        where: { id: resumeId, userId },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileType: true,
          fileBytes: true,
          storagePath: true,
        },
      })
    : await prisma.resume.findFirst({
        where: { userId, isPrimary: true },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileType: true,
          fileBytes: true,
          storagePath: true,
        },
      });

  if (!resume) return null;

  const attachment = await resolveResumeAttachment(resume);
  return {
    resume: {
      id: resume.id,
      title: resume.title,
      fileName: resume.fileName,
      fileType: resume.fileType,
    },
    attachment,
  };
}
