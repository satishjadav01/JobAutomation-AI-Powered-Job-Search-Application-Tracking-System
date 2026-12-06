import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { Document, Packer, Paragraph, TextRun } from "docx";
import PDFDocument from "pdfkit";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

const MERN_RESUME_LINES = [
  "Satish Kumar - MERN Stack Developer",
  "Location: Surat, Gujarat | Open to Remote India & Indian Tech Hubs",
  "Experience: 1.5+ years of full-stack web development experience (2024 - Present)",
  "Expected Salary: 3.5 - 4 LPA",
  "Technical Skills: React, Next.js, Node.js, Express, MongoDB, TypeScript, JavaScript, Tailwind CSS, Redux, PostgreSQL, Prisma, JWT, REST API, Git, HTML, CSS",
  "Summary: MERN Stack Developer with 1.5+ years building production React.js, Next.js, Node.js, Express, and MongoDB applications.",
  "Experience Highlights:",
  "- Built full-stack SaaS dashboards using Next.js, React, TypeScript, and Tailwind CSS.",
  "- Engineered Express.js REST APIs with JWT authentication, Zod validation, and MongoDB/PostgreSQL.",
];

async function createMernPdfBuffer(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    for (const line of MERN_RESUME_LINES) {
      doc.fontSize(11).text(line);
      doc.moveDown(0.4);
    }
    doc.end();
  });
}

async function createMernDocxBuffer(): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: MERN_RESUME_LINES.map(
          (line) =>
            new Paragraph({
              children: [new TextRun(line)],
            })
        ),
      },
    ],
  });
  return Packer.toBuffer(doc);
}

test("AI Resume Analyzer & Job Matching workflow with MERN Stack Developer PDF & DOCX", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `mern_resume_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";
  let pdfResumeId = "";
  let docxResumeId = "";
  let jobId = "";
  let matchId = "";

  t.after(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Register user and seed target MERN job", async () => {
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Satish MERN Dev",
        email,
        password,
      }),
    });
    const regJson = (await regRes.json()) as ApiJson<{
      user: { id: string };
      token: string;
    }>;
    assert.equal(regRes.status, 201);
    userId = regJson.data!.user.id;
    token = regJson.data!.token;

    const jobRes = await fetch(`${baseUrl}/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: "MERN Stack & Next.js Developer",
        companyName: "SuratCloud Tech",
        location: "Surat, Gujarat",
        workMode: "HYBRID",
        experienceRequired: "1.5+ years",
        experienceMinYears: 1.5,
        salaryMin: 300000,
        salaryMax: 420000,
        salaryDisplay: "₹3.5–4.2 LPA",
        skills: ["React", "Next.js", "Node.js", "MongoDB", "Docker", "GraphQL"],
        description:
          "Seeking a MERN Stack Developer with 1.5+ years in React, Next.js, Node.js, MongoDB, Docker, and GraphQL.",
      }),
    });
    const jobJson = (await jobRes.json()) as ApiJson<{ id: string }>;
    assert.equal(jobRes.status, 201);
    jobId = jobJson.data!.id;
  });

  await t.test("Rejects unsupported file formats (.txt)", async () => {
    const form = new FormData();
    form.append(
      "file",
      new Blob(["plain text resume"], { type: "text/plain" }),
      "resume.txt"
    );
    const res = await fetch(`${baseUrl}/resumes/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    assert.equal(res.status, 400);
  });

  await t.test("Uploads & analyzes MERN Stack Developer PDF resume", async () => {
    const pdfBuffer = await createMernPdfBuffer();
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(pdfBuffer)], { type: "application/pdf" }),
      "MERN_Stack_Developer_Resume.pdf"
    );
    form.append("title", "MERN Stack Developer (PDF)");
    form.append("isPrimary", "true");

    const res = await fetch(`${baseUrl}/resumes/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const json = (await res.json()) as ApiJson<{
      resume: {
        id: string;
        fileType: string;
        extractedSkills: string[];
        experienceYears: number;
      };
      matches: {
        id: string;
        matchScore: number;
        matchedSkills: string[];
        missingSkills: string[];
      }[];
    }>;

    assert.equal(res.status, 201);
    assert.equal(json.data?.resume.fileType, "PDF");
    assert.ok(json.data!.resume.extractedSkills.includes("React"));
    assert.ok(json.data!.resume.extractedSkills.includes("Next.js"));
    assert.ok(json.data!.resume.extractedSkills.includes("Node.js"));
    assert.ok(json.data!.resume.extractedSkills.includes("MongoDB"));
    assert.ok(json.data!.resume.extractedSkills.includes("MERN"));
    assert.equal(json.data?.resume.experienceYears, 1.5);

    assert.equal(json.data?.matches.length, 1);
    matchId = json.data!.matches[0].id;
    assert.ok(json.data!.matches[0].matchScore >= 60);
    assert.ok(json.data!.matches[0].missingSkills.includes("Docker"));
    assert.ok(json.data!.matches[0].missingSkills.includes("GraphQL"));
    pdfResumeId = json.data!.resume.id;
  });

  await t.test("Uploads & analyzes MERN Stack Developer DOCX resume", async () => {
    const docxBuffer = await createMernDocxBuffer();
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(docxBuffer)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
      "MERN_Stack_Developer_Resume.docx"
    );
    form.append("title", "MERN Stack Developer (DOCX)");

    const res = await fetch(`${baseUrl}/resumes/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const json = (await res.json()) as ApiJson<{
      resume: {
        id: string;
        fileType: string;
        extractedSkills: string[];
        experienceYears: number;
      };
    }>;

    assert.equal(res.status, 201);
    assert.equal(json.data?.resume.fileType, "DOCX");
    assert.ok(json.data!.resume.extractedSkills.includes("React"));
    assert.ok(json.data!.resume.extractedSkills.includes("MongoDB"));
    assert.equal(json.data?.resume.experienceYears, 1.5);
    docxResumeId = json.data!.resume.id;
  });

  await t.test("Generates cover letter & Q&A, saves user edits, and submits application", async () => {
    const genRes = await fetch(
      `${baseUrl}/resumes/${pdfResumeId}/generate-materials`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jobId }),
      }
    );
    const genJson = (await genRes.json()) as ApiJson<{
      match: {
        id: string;
        coverLetter: string;
        commonAnswers: { id: string; question: string; answer: string }[];
      };
    }>;
    assert.equal(genRes.status, 200);
    assert.ok(genJson.data!.match.coverLetter.includes("SuratCloud Tech"));
    assert.ok(genJson.data!.match.commonAnswers.length >= 3);
    matchId = genJson.data!.match.id;

    // User edits cover letter and first Q&A answer
    const editedCoverLetter = `${genJson.data!.match.coverLetter}\n\nPS: Available to join in Surat immediately.`;
    const editedAnswers = genJson.data!.match.commonAnswers.map((qa, i) =>
      i === 0 ? { ...qa, answer: "Edited answer: Excited to build MERN apps in Surat." } : qa
    );

    const patchRes = await fetch(`${baseUrl}/resumes/matches/${matchId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        coverLetter: editedCoverLetter,
        commonAnswers: editedAnswers,
      }),
    });
    assert.equal(patchRes.status, 200);

    // Submit application with edited cover letter and answers (confirmed)
    const applyRes = await fetch(`${baseUrl}/applications`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jobId,
        resumeId: pdfResumeId,
        status: "APPLIED",
        submissionConfirmed: true,
        coverLetter: editedCoverLetter,
        screeningAnswers: editedAnswers,
      }),
    });
    const applyJson = (await applyRes.json()) as ApiJson<{
      id: string;
      coverLetter: string;
      screeningAnswers: { answer: string }[];
    }>;
    assert.equal(applyRes.status, 201);
    assert.ok(applyJson.data!.coverLetter.includes("Available to join in Surat"));
    assert.ok(
      applyJson.data!.screeningAnswers[0].answer.includes("Edited answer:")
    );

    // Cleanup extra DOCX resume via API
    const delRes = await fetch(`${baseUrl}/resumes/${docxResumeId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
  });
});
