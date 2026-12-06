export interface UserDiscoveryPreferences {
  roles: string[];
  skills: string[];
  experienceYears: number;
  locations: string[];
  expectedSalaryMinInr: number;
  expectedSalaryMaxInr: number;
}

export const DEFAULT_USER_PREFERENCES: UserDiscoveryPreferences = {
  roles: [
    "React.js Developer",
    "Frontend Developer",
    "Next.js Developer",
    "Node.js Developer",
    "MERN Stack Developer",
    "Full Stack Developer",
  ],
  skills: [
    "React",
    "Next.js",
    "Node.js",
    "TypeScript",
    "JavaScript",
    "MongoDB",
    "Express",
    "PostgreSQL",
    "Tailwind CSS",
    "Redux",
    "HTML",
    "CSS",
  ],
  experienceYears: 1.5,
  locations: [
    "Surat, Gujarat",
    "Remote India",
    "Bengaluru",
    "Pune",
    "Hyderabad",
    "Ahmedabad",
    "Mumbai",
    "Noida",
    "Gurugram",
    "Chennai",
  ],
  expectedSalaryMinInr: 300000,
  expectedSalaryMaxInr: 400000,
};

const ROLE_KEYWORDS = [
  "react",
  "reactjs",
  "react.js",
  "next.js",
  "nextjs",
  "frontend",
  "front-end",
  "front end",
  "node.js",
  "nodejs",
  "mern",
  "full stack",
  "full-stack",
  "fullstack",
  "javascript",
  "typescript",
  "web developer",
  "ui engineer",
  "software engineer",
  "sde",
];

const SKILL_CATALOG = [
  "React",
  "Next.js",
  "Node.js",
  "TypeScript",
  "JavaScript",
  "MongoDB",
  "Express",
  "PostgreSQL",
  "Tailwind CSS",
  "Redux",
  "GraphQL",
  "REST API",
  "Docker",
  "AWS",
  "Git",
  "HTML",
  "CSS",
];

const INDIAN_CITY_KEYWORDS = [
  "india",
  "surat",
  "gujarat",
  "ahmedabad",
  "vadodara",
  "bengaluru",
  "bangalore",
  "pune",
  "hyderabad",
  "mumbai",
  "navi mumbai",
  "thane",
  "delhi",
  "ncr",
  "noida",
  "gurugram",
  "gurgaon",
  "chennai",
  "kolkata",
  "jaipur",
  "indore",
  "kochi",
  "chandigarh",
  "remote",
  "anywhere",
  "worldwide",
];

export function stripHtml(raw: string | undefined | null): string {
  if (!raw) return "";
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function isPostedWithinLast24Hours(postedAt: Date): boolean {
  const diffMs = Date.now() - postedAt.getTime();
  return diffMs >= 0 && diffMs <= 24 * 60 * 60 * 1000;
}

export function extractSkills(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];

  for (const skill of SKILL_CATALOG) {
    const token = skill.toLowerCase();
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    if (regex.test(lower)) {
      found.push(skill);
    }
  }

  return found;
}

export function extractExperience(text: string): {
  label: string | null;
  minYears: number | null;
} {
  const cleaned = text.replace(/–|—/g, "-");
  const rangeMatch = cleaned.match(
    /(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/i
  );
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    return {
      label: `${rangeMatch[1]}–${rangeMatch[2]} years`,
      minYears: Number.isFinite(min) ? min : null,
    };
  }

  const singleMatch = cleaned.match(
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s*(?:of\s+)?(?:experience|exp)?/i
  );
  if (singleMatch) {
    const min = Number(singleMatch[1]);
    return {
      label: `${singleMatch[1]}+ years`,
      minYears: Number.isFinite(min) ? min : null,
    };
  }

  return { label: null, minYears: null };
}

export function extractInrSalary(text: string): {
  minInr?: number;
  maxInr?: number;
  display?: string;
} {
  const cleaned = text.replace(/–|—/g, "-");
  const lpaRange = cleaned.match(
    /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*lpa/i
  );
  if (lpaRange) {
    const minLpa = Number(lpaRange[1]);
    const maxLpa = Number(lpaRange[2]);
    return {
      minInr: Math.round(minLpa * 100000),
      maxInr: Math.round(maxLpa * 100000),
      display: `₹${minLpa}–${maxLpa} LPA`,
    };
  }

  const singleLpa = cleaned.match(
    /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*lpa/i
  );
  if (singleLpa) {
    const lpa = Number(singleLpa[1]);
    return {
      minInr: Math.round(lpa * 100000),
      maxInr: Math.round(lpa * 100000),
      display: `₹${lpa} LPA`,
    };
  }

  return {};
}

export function isRelevantRoleAndLocation(params: {
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  description: string;
}): boolean {
  const titleLower = params.title.toLowerCase();
  const fullText = `${params.title} ${params.description}`.toLowerCase();
  const locLower = params.location.toLowerCase();

  const matchesRole = ROLE_KEYWORDS.some(
    (kw) => titleLower.includes(kw) || fullText.includes(kw)
  );

  // Exclude unrelated non-dev roles unless title specifically matches dev keywords
  const isSoftwareRole =
    matchesRole &&
    !/sales|recruiter|hr |marketing|account executive|customer support|finance/i.test(
      titleLower
    );

  if (!isSoftwareRole) return false;

  const isIndiaOrRemote =
    params.workMode === "REMOTE" ||
    INDIAN_CITY_KEYWORDS.some((city) => locLower.includes(city));

  return isIndiaOrRemote;
}

export function scoreDiscoveredJob(params: {
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  skills: string[];
  experienceMinYears: number | null;
  salaryMin?: number;
  salaryMax?: number;
  preferences?: UserDiscoveryPreferences;
}): {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
} {
  const prefs = params.preferences ?? DEFAULT_USER_PREFERENCES;
  const titleLower = params.title.toLowerCase();
  const locLower = params.location.toLowerCase();

  let score = 45;

  if (
    /react|next\.?js|frontend|front-end|node\.?js|mern|full[- ]?stack/i.test(
      titleLower
    )
  ) {
    score += 22;
  } else {
    score += 10;
  }

  const jobSkillsLower = new Set(params.skills.map((s) => s.toLowerCase()));
  const matchedSkills = prefs.skills.filter((s) =>
    jobSkillsLower.has(s.toLowerCase())
  );
  const missingSkills = prefs.skills
    .slice(0, 6)
    .filter((s) => !jobSkillsLower.has(s.toLowerCase()));

  score += Math.min(20, matchedSkills.length * 4);

  if (locLower.includes("surat")) {
    score += 12;
  } else if (
    locLower.includes("india") ||
    params.workMode === "REMOTE"
  ) {
    score += 10;
  } else {
    score += 6;
  }

  if (params.experienceMinYears !== null) {
    if (params.experienceMinYears <= prefs.experienceYears + 0.5) {
      score += 8;
    } else if (params.experienceMinYears >= 4) {
      score -= 12;
    }
  }

  if (
    params.salaryMax !== undefined &&
    params.salaryMax >= prefs.expectedSalaryMinInr
  ) {
    score += 5;
  }

  return {
    matchScore: Math.max(25, Math.min(99, score)),
    matchedSkills,
    missingSkills,
  };
}

const IGNORED_EMAIL_PREFIXES = [
  "noreply",
  "no-reply",
  "donotreply",
  "do-not-reply",
  "bounce",
  "mailer-daemon",
  "privacy",
  "legal",
  "abuse",
  "unsubscribe",
];

const IGNORED_EMAIL_DOMAINS = [
  "example.com",
  "test.com",
  "sentry.io",
  "wixpress.com",
  "w3.org",
];

const RECRUITER_PREFIX_PRIORITY = [
  "hr",
  "hiring",
  "careers",
  "jobs",
  "talent",
  "recruiting",
  "recruitment",
  "people",
];

export function extractPublicRecruiterEmail(
  text: string | null | undefined,
  companyWebsite?: string | null
): string | null {
  if (!text) return null;
  const matches = text.match(
    /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g
  );
  if (!matches || matches.length === 0) return null;

  let companyHost = "";
  if (companyWebsite) {
    try {
      companyHost = new URL(companyWebsite).hostname
        .replace(/^www\./i, "")
        .toLowerCase();
    } catch {
      companyHost = "";
    }
  }

  const candidates = Array.from(
    new Set(matches.map((m) => m.trim().toLowerCase()))
  ).filter((email) => {
    const [local, domain] = email.split("@");
    if (!local || !domain) return false;
    if (IGNORED_EMAIL_PREFIXES.some((p) => local.startsWith(p))) return false;
    if (IGNORED_EMAIL_DOMAINS.some((d) => domain.endsWith(d))) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const scoreEmail = (email: string) => {
      const [local, domain] = email.split("@");
      let score = 0;
      if (RECRUITER_PREFIX_PRIORITY.some((p) => local.startsWith(p))) {
        score += 10;
      }
      if (companyHost && domain.endsWith(companyHost)) {
        score += 5;
      }
      return score;
    };
    return scoreEmail(b) - scoreEmail(a);
  });

  return candidates[0];
}
