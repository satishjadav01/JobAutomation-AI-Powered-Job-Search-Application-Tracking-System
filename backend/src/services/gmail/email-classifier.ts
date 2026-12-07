import { ApplicationStatus, EmailCategory } from "@prisma/client";

export interface ClassificationResult {
  category: EmailCategory;
  targetStatus: ApplicationStatus | null;
  employerResponseSummary: string;
}

export interface MatchedApplicationCandidate {
  id: string;
  status: ApplicationStatus;
  companyName: string | null;
  jobTitle: string | null;
  job: {
    title: string;
    company: { name: string; website: string | null };
  };
}

export interface EmailMatchResult {
  applicationId: string | null;
  confidence: number;
  matchedCompany: string | null;
  matchedTitle: string | null;
}

export function classifyEmployerEmail(params: {
  subject: string;
  body: string;
  sender?: string;
}): ClassificationResult {
  const text = `${params.subject} ${params.body}`.toLowerCase();

  if (
    /offer letter|pleased to extend an offer|formal offer|compensation package|congratulations on your offer|offer of employment/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.OFFER_LETTER,
      targetStatus: ApplicationStatus.SELECTED,
      employerResponseSummary: "Offer letter received",
    };
  }

  if (
    /unfortunately|not moving forward|other candidates|regret to inform|decided not to proceed|position has been filled|will not be advancing|not selected/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.REJECTION,
      targetStatus: ApplicationStatus.REJECTED,
      employerResponseSummary: "Application rejected by employer",
    };
  }

  if (
    /coding assessment|online assessment|coding challenge|coding round|technical assessment|hackerrank|codility|coderbyte|take-home assignment|take home test|assessment link/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.ASSESSMENT,
      targetStatus: ApplicationStatus.UNDER_REVIEW,
      employerResponseSummary: "Assessment / coding round invitation",
    };
  }

  if (
    /interview invitation|schedule an interview|schedule a call|technical interview|hiring manager screen|interview loop|zoom interview|google meet|availability for an interview|invite you to interview/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.INTERVIEW_INVITATION,
      targetStatus: ApplicationStatus.INTERVIEW,
      employerResponseSummary: "Interview invitation received",
    };
  }

  if (
    /shortlisted|moved to the next round|selected for further|profile has been shortlisted/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.SHORTLISTED,
      targetStatus: ApplicationStatus.SHORTLISTED,
      employerResponseSummary: "Application shortlisted",
    };
  }

  if (
    /additional information|please share your|could you provide|updated resume|expected ctc|current ctc|notice period/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.ADDITIONAL_INFORMATION,
      targetStatus: ApplicationStatus.UNDER_REVIEW,
      employerResponseSummary: "Recruiter requested additional information",
    };
  }

  if (
    /follow up|following up|checking in on your application|status update/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.RECRUITER_FOLLOW_UP,
      targetStatus: ApplicationStatus.UNDER_REVIEW,
      employerResponseSummary: "Recruiter follow-up received",
    };
  }

  if (
    /thank you for applying|thanks for applying|application received|we have received your application|application confirmation|thank you for your interest in|successfully submitted your application/i.test(
      text
    )
  ) {
    return {
      category: EmailCategory.APPLICATION_CONFIRMATION,
      targetStatus: ApplicationStatus.APPLIED,
      employerResponseSummary: "Application confirmed by employer email",
    };
  }

  return {
    category: EmailCategory.OTHER,
    targetStatus: null,
    employerResponseSummary: "Employer email received",
  };
}

function extractDomain(emailOrUrl: string | null | undefined): string | null {
  if (!emailOrUrl) return null;
  const emailMatch = emailOrUrl.match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
  if (emailMatch) {
    return emailMatch[1].toLowerCase().replace(/^www\./, "");
  }
  try {
    const parsed = new URL(
      emailOrUrl.startsWith("http") ? emailOrUrl : `https://${emailOrUrl}`
    );
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function matchEmailToApplication(
  params: {
    sender: string;
    subject: string;
    body: string;
  },
  applications: MatchedApplicationCandidate[]
): EmailMatchResult {
  const senderLower = params.sender.toLowerCase();
  const senderDomain = extractDomain(senderLower);
  const fullText = `${params.subject} ${params.body}`.toLowerCase();

  let best: EmailMatchResult = {
    applicationId: null,
    confidence: 0,
    matchedCompany: null,
    matchedTitle: null,
  };

  for (const app of applications) {
    const company = (app.companyName ?? app.job.company.name).trim();
    const title = (app.jobTitle ?? app.job.title).trim();
    const companyLower = company.toLowerCase();
    const titleLower = title.toLowerCase();

    let score = 0;

    // 1. Company name match in sender, subject, or body
    const companyToken = companyLower.replace(/\s+(inc|llc|ltd|corp|labs|tech)\.?$/i, "").trim();
    if (companyLower.length >= 2 && (fullText.includes(companyLower) || (companyToken.length >= 3 && fullText.includes(companyToken)))) {
      score += 0.5;
    }

    // 2. Sender domain matches company name or website
    const websiteDomain = extractDomain(app.job.company.website);
    if (senderDomain) {
      if (websiteDomain && senderDomain === websiteDomain) {
        score += 0.35;
      } else if (
        companyToken.length >= 3 &&
        senderDomain.includes(companyToken.replace(/[^a-z0-9]/g, ""))
      ) {
        score += 0.3;
      }
    }

    // 3. Job title or key role words match in subject/body
    if (titleLower.length >= 3 && fullText.includes(titleLower)) {
      score += 0.3;
    } else {
      const words = titleLower
        .split(/[^a-z0-9.+#]+/)
        .filter((w) => w.length >= 3 && !["and", "the", "for", "with"].includes(w));
      const matchedWords = words.filter((w) => fullText.includes(w));
      if (words.length > 0 && matchedWords.length >= Math.min(2, words.length)) {
        score += 0.2;
      }
    }

    const clamped = Math.min(1, Number(score.toFixed(2)));
    if (clamped > best.confidence) {
      best = {
        applicationId: app.id,
        confidence: clamped,
        matchedCompany: company,
        matchedTitle: title,
      };
    }
  }

  if (best.confidence < 0.5) {
    return {
      applicationId: null,
      confidence: best.confidence,
      matchedCompany: null,
      matchedTitle: null,
    };
  }

  return best;
}

export function generateSuggestedReply(params: {
  candidateName: string;
  category: EmailCategory;
  companyName: string | null;
  jobTitle: string | null;
  subject: string;
}): string {
  const company = params.companyName ?? "your team";
  const role = params.jobTitle ?? "the role";

  switch (params.category) {
    case EmailCategory.INTERVIEW_INVITATION:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for inviting me to interview for the ${role} position at ${company}. I would be delighted to speak with the team.`,
        ``,
        `I am available Monday through Friday between 10:00 AM and 6:00 PM IST. Please let me know which slot works best or share the scheduling link.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.ASSESSMENT:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for sharing the assessment details for the ${role} role at ${company}. I have received the instructions and will complete the round within the requested timeline.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.OFFER_LETTER:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you very much for extending the offer for the ${role} position at ${company}! I am thrilled about the opportunity to join the team.`,
        ``,
        `I am reviewing the offer details and will follow up promptly with any questions or my signed confirmation.`,
        ``,
        `Warm regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.APPLICATION_CONFIRMATION:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for confirming receipt of my application for the ${role} position at ${company}. I look forward to hearing from you regarding next steps.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.SHORTLISTED:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for shortlisting my profile for the ${role} position at ${company}. I am excited to move forward and look forward to the next steps.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.ADDITIONAL_INFORMATION:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for reaching out regarding the ${role} position at ${company}. Please find the requested details below and let me know if anything else is needed.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.RECRUITER_FOLLOW_UP:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for following up on my application for ${role} at ${company}. I remain very interested in the role and am happy to connect at your convenience.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    case EmailCategory.REJECTION:
      return [
        `Hi Hiring Team,`,
        ``,
        `Thank you for letting me know about the update on the ${role} position at ${company}. I appreciate your time and would welcome staying connected for future openings that match my React, Next.js, and Node.js experience.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");

    default:
      return [
        `Hi,`,
        ``,
        `Thank you for your message regarding "${params.subject}". Please let me know if any additional information is needed from my side.`,
        ``,
        `Best regards,`,
        params.candidateName,
      ].join("\n");
  }
}

export interface ExtractedInterviewDetails {
  interviewDate: string | null;
  interviewTime: string | null;
  timezone: string;
  interviewType: string | null;
  meetingLink: string | null;
  recruiterName: string | null;
  recruiterEmail: string | null;
}

export function extractInterviewDetails(params: {
  subject: string;
  body: string;
  sender: string;
}): ExtractedInterviewDetails {
  const full = `${params.subject}\n${params.body}`;
  const linkMatch = full.match(
    /https?:\/\/[^\s"'<>]*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|calendly\.com)[^\s"'<>]*/i
  );
  const dateMatch = full.match(
    /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{2,4}|(?:Monday|Tuesday|Wednesday|Thursday|Friday))\b/i
  );
  const timeMatch = full.match(/\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\b/i);
  const tzMatch = full.match(/\b(IST|UTC|PST|EST|GMT|Asia\/Kolkata)\b/i);
  const emailMatch = params.sender.match(/([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i);
  const nameMatch = params.sender.match(/^([^<]+)</);

  let interviewType: string | null = null;
  if (/technical/i.test(full)) interviewType = "Technical Interview";
  else if (/hr|screen/i.test(full)) interviewType = "HR / Screening";
  else if (/final|manager/i.test(full)) interviewType = "Hiring Manager / Final";

  return {
    interviewDate: dateMatch?.[0] ?? null,
    interviewTime: timeMatch?.[0] ?? null,
    timezone: tzMatch?.[1] ?? "Asia/Kolkata",
    interviewType,
    meetingLink: linkMatch?.[0] ?? null,
    recruiterName: nameMatch?.[1]?.trim() || null,
    recruiterEmail: emailMatch?.[1] ?? null,
  };
}
