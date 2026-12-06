import path from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { BadRequestError } from "../../lib/errors";

export type SupportedResumeType = "PDF" | "DOCX";

export function detectResumeFileType(
  fileName: string,
  mimeType: string
): SupportedResumeType {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf" || mimeType === "application/pdf") {
    return "PDF";
  }
  if (
    ext === ".docx" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "DOCX";
  }
  throw new BadRequestError(
    "Unsupported file format. Please upload a .pdf or .docx resume."
  );
}

export async function extractResumeText(
  buffer: Buffer,
  fileType: SupportedResumeType
): Promise<string> {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestError("Uploaded resume file is empty.");
  }

  let rawText = "";

  if (fileType === "PDF") {
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      rawText = result.text ?? "";
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  } else {
    const result = await mammoth.extractRawText({ buffer });
    rawText = result.value ?? "";
  }

  const normalized = rawText
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (normalized.length < 20) {
    throw new BadRequestError(
      "Could not extract readable text from the uploaded resume. Ensure it is not a scanned image-only file."
    );
  }

  return normalized;
}
