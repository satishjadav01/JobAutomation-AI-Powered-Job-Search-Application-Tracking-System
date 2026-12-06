import { env } from "../../config/env";
import {
  extractExperience,
  extractSkills,
} from "../discovery/matcher";

export interface CommonQuestionAnswer {
  id: string;
  question: string;
  answer: string;
}

export interface ResumeAnalysisResult {
  summary: string;
  extractedSkills: string[];
  experienceYears: number;
  experienceLabel: string;
  analysisMode: "gemini" | "openai" | "deterministic";
}

export interface JobMatchComparisonResult {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  notes: string;
  analysisMode: "gemini" | "openai" | "deterministic";
}

export interface GeneratedMaterialsResult {
  coverLetter: string;
  commonAnswers: CommonQuestionAnswer[];
  analysisMode: "gemini" | "openai" | "deterministic";
}

export interface AiProviderStatus {
  available: boolean;
  provider: "gemini" | "openai" | "deterministic-fallback";
  model: string;
  reason?: string;
}

export function getAiProviderStatus(): AiProviderStatus {
  if (env.GEMINI_API_KEY?.trim()) {
    return {
      available: true,
      provider: "gemini",
      model: env.GEMINI_MODEL,
    };
  }
  if (env.OPENAI_API_KEY?.trim()) {
    return {
      available: true,
      provider: "openai",
      model: env.OPENAI_MODEL,
    };
  }
  return {
    available: false,
    provider: "deterministic-fallback",
    model: "local-nlp-matcher",
    reason:
      "GEMINI_API_KEY and OPENAI_API_KEY are not set in backend/.env. Using deterministic NLP analysis & structured templates.",
  };
}

async function callJsonPrompt<T>(prompt: string): Promise<{
  data: T;
  mode: "gemini" | "openai";
} | null> {
  if (env.GEMINI_API_KEY?.trim()) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY.trim())}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (rawText) {
        return { data: JSON.parse(rawText) as T, mode: "gemini" };
      }
    }
  }

  if (env.OPENAI_API_KEY?.trim()) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        response_format: { type: "json_object" },
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are a precise technical career assistant. Return strictly valid JSON.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const rawText = json.choices?.[0]?.message?.content;
      if (rawText) {
        return { data: JSON.parse(rawText) as T, mode: "openai" };
      }
    }
  }

  return null;
}

const EXTRA_SKILLS = [
  "MERN",
  "Next.js",
  "React",
  "Node.js",
  "Express",
  "MongoDB",
  "TypeScript",
  "JavaScript",
  "PostgreSQL",
  "Prisma",
  "Tailwind CSS",
  "Redux",
  "JWT",
  "REST API",
  "GraphQL",
  "Docker",
  "Git",
  "HTML",
  "CSS",
  "Redis",
  "BullMQ",
];

function extractAllTechnicalSkills(text: string): string[] {
  const fromCatalog = extractSkills(text);
  const lower = text.toLowerCase();
  const combined = new Set(fromCatalog);

  for (const skill of EXTRA_SKILLS) {
    const escaped = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    if (regex.test(lower)) {
      combined.add(skill);
    }
  }

  if (
    combined.has("MongoDB") &&
    combined.has("Express") &&
    combined.has("React") &&
    combined.has("Node.js")
  ) {
    combined.add("MERN");
  }

  return Array.from(combined);
}

function estimateExperienceFromDates(text: string): {
  years: number;
  label: string;
} {
  const explicit = extractExperience(text);
  if (explicit.minYears !== null) {
    return {
      years: explicit.minYears,
      label: explicit.label ?? `${explicit.minYears}+ years`,
    };
  }

  // Fallback: detect year ranges like 2023 - Present or 2024 - 2026
  const yearsFound = Array.from(text.matchAll(/\b(20\d{2})\b/g)).map((m) =>
    Number(m[1])
  );
  if (yearsFound.length >= 1) {
    const minYear = Math.min(...yearsFound);
    const currentYear = new Date().getFullYear();
    const span = Math.max(0.5, Math.min(15, currentYear - minYear));
    return {
      years: Number(span.toFixed(1)),
      label: `${span.toFixed(1)}+ years`,
    };
  }

  return { years: 1.5, label: "1.5+ years (estimated)" };
}

export async function analyzeResumeText(
  extractedText: string
): Promise<ResumeAnalysisResult> {
  const snippet = extractedText.slice(0, 8000);

  try {
    const ai = await callJsonPrompt<{
      summary: string;
      extractedSkills: string[];
      experienceYears: number;
      experienceLabel: string;
    }>(
      `Analyze this developer resume text and return JSON with keys: summary (2 concise sentences), extractedSkills (array of technical skill strings), experienceYears (number), experienceLabel (e.g. "1.5+ years").\n\nResume:\n${snippet}`
    );

    if (ai?.data && Array.isArray(ai.data.extractedSkills)) {
      return {
        summary: ai.data.summary,
        extractedSkills: ai.data.extractedSkills,
        experienceYears: Number(ai.data.experienceYears) || 1.5,
        experienceLabel:
          ai.data.experienceLabel ||
          `${Number(ai.data.experienceYears) || 1.5}+ years`,
        analysisMode: ai.mode,
      };
    }
  } catch {
    // Fall back cleanly to deterministic extraction
  }

  const skills = extractAllTechnicalSkills(extractedText);
  const exp = estimateExperienceFromDates(extractedText);
  const topSkills = skills.slice(0, 6).join(", ") || "Full Stack Web Development";

  return {
    summary: `Developer profile with ${exp.label} of experience specializing in ${topSkills}.`,
    extractedSkills: skills,
    experienceYears: exp.years,
    experienceLabel: exp.label,
    analysisMode: "deterministic",
  };
}

export async function compareResumeAgainstJob(params: {
  resumeText: string;
  resumeSkills: string[];
  experienceYears: number;
  jobTitle: string;
  companyName: string;
  jobDescription: string;
  jobSkills: string[];
  jobExperienceMinYears?: number | null;
}): Promise<JobMatchComparisonResult> {
  const requiredSkills = Array.from(
    new Set([
      ...params.jobSkills,
      ...extractAllTechnicalSkills(
        `${params.jobTitle} ${params.jobDescription}`
      ),
    ])
  );

  try {
    const ai = await callJsonPrompt<{
      matchScore: number;
      matchedSkills: string[];
      missingSkills: string[];
      notes: string;
    }>(
      `Compare this candidate resume against the target job. Return JSON with keys: matchScore (integer 0-100), matchedSkills (string[]), missingSkills (string[]), notes (1 concise sentence).\n\nCandidate Skills: ${params.resumeSkills.join(", ")}\nCandidate Experience: ${params.experienceYears} years\nResume Excerpt: ${params.resumeText.slice(0, 2500)}\n\nJob: ${params.jobTitle} at ${params.companyName}\nJob Skills: ${requiredSkills.join(", ")}\nJob Description: ${params.jobDescription.slice(0, 2500)}`
    );

    if (ai?.data && typeof ai.data.matchScore === "number") {
      return {
        matchScore: Math.max(0, Math.min(100, Math.round(ai.data.matchScore))),
        matchedSkills: ai.data.matchedSkills ?? [],
        missingSkills: ai.data.missingSkills ?? [],
        notes: ai.data.notes ?? "AI skill comparison complete.",
        analysisMode: ai.mode,
      };
    }
  } catch {
    // Fall back to deterministic scoring
  }

  const resumeSet = new Set(params.resumeSkills.map((s) => s.toLowerCase()));
  const matchedSkills = requiredSkills.filter((s) =>
    resumeSet.has(s.toLowerCase())
  );
  const missingSkills = requiredSkills.filter(
    (s) => !resumeSet.has(s.toLowerCase())
  );

  let score = 50;
  if (requiredSkills.length > 0) {
    score = Math.round((matchedSkills.length / requiredSkills.length) * 75) + 20;
  } else if (params.resumeSkills.length > 0) {
    score = 72;
  }

  if (
    params.jobExperienceMinYears != null &&
    params.experienceYears + 0.5 >= params.jobExperienceMinYears
  ) {
    score += 5;
  } else if (
    params.jobExperienceMinYears != null &&
    params.jobExperienceMinYears - params.experienceYears >= 2
  ) {
    score -= 10;
  }

  const clamped = Math.max(25, Math.min(98, score));
  return {
    matchScore: clamped,
    matchedSkills,
    missingSkills,
    notes:
      missingSkills.length > 0
        ? `Matched ${matchedSkills.length} key skills; consider highlighting or upskilling in ${missingSkills.slice(0, 3).join(", ")}.`
        : `Strong alignment across ${matchedSkills.length} required technical skills.`,
    analysisMode: "deterministic",
  };
}

export async function generateCoverLetterAndAnswers(params: {
  candidateName: string;
  resumeText: string;
  resumeSkills: string[];
  experienceLabel: string;
  jobTitle: string;
  companyName: string;
  jobLocation: string;
  jobDescription: string;
  matchedSkills: string[];
  missingSkills: string[];
}): Promise<GeneratedMaterialsResult> {
  try {
    const ai = await callJsonPrompt<{
      coverLetter: string;
      commonAnswers: { question: string; answer: string }[];
    }>(
      `Generate a concise, tailored cover letter (max 220 words) and answers for 4 common application questions as JSON: { "coverLetter": string, "commonAnswers": [{ "question": string, "answer": string }] }.\n\nCandidate: ${params.candidateName} (${params.experienceLabel})\nSkills: ${params.resumeSkills.join(", ")}\nResume Excerpt: ${params.resumeText.slice(0, 2500)}\n\nTarget Role: ${params.jobTitle} at ${params.companyName} (${params.jobLocation})\nMatched Skills: ${params.matchedSkills.join(", ")}\nMissing Skills: ${params.missingSkills.join(", ")}\nJob Description: ${params.jobDescription.slice(0, 2000)}`
    );

    if (
      ai?.data?.coverLetter &&
      Array.isArray(ai.data.commonAnswers) &&
      ai.data.commonAnswers.length > 0
    ) {
      return {
        coverLetter: ai.data.coverLetter,
        commonAnswers: ai.data.commonAnswers.map((item, idx) => ({
          id: `qa-${idx + 1}`,
          question: item.question,
          answer: item.answer,
        })),
        analysisMode: ai.mode,
      };
    }
  } catch {
    // Fall back to structured personalized template
  }

  const primaryStack =
    params.matchedSkills.slice(0, 5).join(", ") ||
    params.resumeSkills.slice(0, 5).join(", ") ||
    "React.js, Next.js, Node.js, and MongoDB";

  const coverLetter = [
    `Dear ${params.companyName} Hiring Team,`,
    ``,
    `I am excited to apply for the ${params.jobTitle} position at ${params.companyName}${params.jobLocation ? ` (${params.jobLocation})` : ""}. With ${params.experienceLabel} of hands-on experience building production web applications, I bring practical expertise across ${primaryStack}.`,
    ``,
    `In my recent work, I have built responsive user interfaces with React.js and Next.js alongside scalable REST APIs using Node.js, Express, and MongoDB/PostgreSQL—focusing on clean component architecture, type safety, and reliable delivery.`,
    ``,
    params.missingSkills.length > 0
      ? `While I am actively expanding my depth in ${params.missingSkills.slice(0, 2).join(" and ")}, my strong foundation across ${primaryStack} allows me to ramp up quickly and contribute immediately.`
      : `My background aligns directly with the core technical requirements for this role, and I would welcome the opportunity to contribute to ${params.companyName}'s engineering team.`,
    ``,
    `Thank you for your time and consideration.`,
    ``,
    `Best regards,`,
    params.candidateName,
  ].join("\n");

  const commonAnswers: CommonQuestionAnswer[] = [
    {
      id: "qa-1",
      question: `Why are you interested in the ${params.jobTitle} role at ${params.companyName}?`,
      answer: `${params.companyName} aligns closely with my ${params.experienceLabel} background in ${primaryStack}. I enjoy shipping full-stack user-facing features and want to apply my React, Next.js, and Node.js skills to real product challenges at ${params.companyName}.`,
    },
    {
      id: "qa-2",
      question:
        "Describe a relevant MERN / Full Stack project you built and your technical contribution.",
      answer: `I architected and delivered full-stack web applications using React.js, Next.js, Node.js, Express, and MongoDB/PostgreSQL—implementing JWT authentication, validation, REST endpoints, responsive UI components, and database optimization.`,
    },
    {
      id: "qa-3",
      question:
        "What are your total years of experience, notice period, and location/compensation preferences?",
      answer: `I have ${params.experienceLabel} of development experience, am available promptly, and am open to roles in Surat, Gujarat, Remote India, or major Indian tech hubs with an expected range around ₹3–4 LPA (flexible based on role scope).`,
    },
    {
      id: "qa-4",
      question:
        "How do you handle unfamiliar technologies or skills listed in a job description?",
      answer:
        params.missingSkills.length > 0
          ? `Although ${params.missingSkills.slice(0, 3).join(", ")} are newer to my daily workflow, I learn quickly by reading official documentation and shipping small end-to-end prototypes, building on my core JavaScript/TypeScript fundamentals.`
          : `I ramp up rapidly through official documentation, type-safe prototyping, and code reviews, drawing on strong TypeScript, React, and Node.js fundamentals.`,
    },
  ];

  return {
    coverLetter,
    commonAnswers,
    analysisMode: "deterministic",
  };
}

export async function generateRecruiterOutreachEmail(params: {
  candidateName: string;
  resumeSkills: string[];
  experienceLabel: string;
  jobTitle: string;
  companyName: string;
  jobLocation: string;
  matchedSkills: string[];
  hasAttachment: boolean;
}): Promise<{ subject: string; body: string; analysisMode: string }> {
  const topSkills =
    params.matchedSkills.slice(0, 5).join(", ") ||
    params.resumeSkills.slice(0, 5).join(", ") ||
    "React.js, Next.js, Node.js, TypeScript";

  try {
    const ai = await callJsonPrompt<{ subject: string; body: string }>(
      `Write a concise, respectful, high-impact application email to a recruiter/HR contact as JSON { "subject": string, "body": string }.\nKeep subject under 90 chars and body under 170 words. Do not exaggerate or make false claims.\n\nCandidate: ${params.candidateName} (${params.experienceLabel})\nMatched Skills: ${topSkills}\nTarget Role: ${params.jobTitle} at ${params.companyName} (${params.jobLocation})\nResume Attached: ${params.hasAttachment ? "Yes" : "Summary included"}`
    );

    if (ai?.data?.subject && ai.data.body) {
      return {
        subject: ai.data.subject.slice(0, 140),
        body: ai.data.body,
        analysisMode: ai.mode,
      };
    }
  } catch {
    // Fall back to clean deterministic outreach template
  }

  const subject = `Application for ${params.jobTitle} — ${params.candidateName} (${topSkills.split(",")[0].trim()}, ${params.experienceLabel})`;

  const body = [
    `Hello ${params.companyName} Hiring Team,`,
    ``,
    `I am writing to apply for the ${params.jobTitle} position${params.jobLocation ? ` (${params.jobLocation})` : ""} at ${params.companyName}. I bring ${params.experienceLabel} of hands-on full-stack development experience working with ${topSkills}.`,
    ``,
    `Highlights from my work include building responsive React.js / Next.js interfaces, type-safe Node.js / Express REST APIs, and PostgreSQL / MongoDB data models with a focus on clean architecture and reliable production delivery.`,
    ``,
    params.hasAttachment
      ? `I have attached my updated resume for your review and would appreciate the opportunity to discuss how I can contribute to ${params.companyName}'s engineering team.`
      : `I would welcome the opportunity to share my resume and discuss how my background aligns with ${params.companyName}'s engineering team.`,
    ``,
    `Best regards,`,
    params.candidateName,
  ].join("\n");

  return {
    subject,
    body,
    analysisMode: "deterministic",
  };
}
