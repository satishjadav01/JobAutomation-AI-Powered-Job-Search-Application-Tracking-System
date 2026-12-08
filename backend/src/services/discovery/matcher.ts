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
    "Junior Software Engineer",
  ],
  skills: [
    "React",
    "React.js",
    "Next.js",
    "Node.js",
    "TypeScript",
    "JavaScript",
    "MongoDB",
    "Express",
    "SQL",
    "PostgreSQL",
    "HTML",
    "CSS",
    "Git",
    "GitHub",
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
  "junior software",
  "junior developer",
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
  "SQL",
  "PostgreSQL",
  "Tailwind CSS",
  "Redux",
  "GraphQL",
  "REST API",
  "Docker",
  "AWS",
  "Git",
  "GitHub",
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

const GUJARAT_LOCATION_KEYWORDS = [
  "gujarat",
  "surat",
  "ahmedabad",
  "vadodara",
  "baroda",
  "rajkot",
  "gandhinagar",
  "bhavnagar",
  "jamnagar",
];

const STRICT_ALLOWED_ROLE_PATTERNS = [
  /\bfull[- ]?stack\b/i,
  /\bmern\b/i,
  /\breact(\.js|js)?\b/i,
  /\bnode(\.js|js)?\b/i,
  /\bnext(\.js|js)?\b/i,
  /\bpython\b/i,
  /\b(junior|associate)\s+software\s+(engineer|developer)\b/i,
  /\bsoftware\s+engineer\b/i,
  /\bfront[- ]?end\s+(developer|engineer)\b/i,
  /\bback[- ]?end\s+(developer|engineer)\b/i,
];

export function isRelevantRoleAndLocation(params: {
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  description: string;
}): boolean {
  const titleLower = params.title.toLowerCase();
  const fullText = `${params.title} ${params.description}`.toLowerCase();
  const locLower = params.location.trim().toLowerCase();

  // Exclude unrelated non-dev roles immediately
  if (
    /sales|recruiter|hr |human resource|marketing|account executive|customer support|finance|content writer|copywriter|graphic designer|data entry/i.test(
      titleLower
    )
  ) {
    return false;
  }

  // Must match one of the 9 allowed developer role families
  const matchesAllowedRole = STRICT_ALLOWED_ROLE_PATTERNS.some(
    (pattern) => pattern.test(titleLower) || pattern.test(fullText)
  );
  if (!matchesAllowedRole) {
    return false;
  }

  // Unknown or unspecified location/workMode without Remote -> reject
  if (!locLower || locLower === "unknown" || locLower === "unspecified") {
    return params.workMode === "REMOTE";
  }

  // Gujarat: allow ONSITE, REMOTE, HYBRID
  if (GUJARAT_LOCATION_KEYWORDS.some((city) => locLower.includes(city))) {
    return true;
  }

  // Rest of India or Outside India: REMOTE only
  const isRemote =
    params.workMode === "REMOTE" ||
    locLower.includes("remote") ||
    locLower.includes("work from home") ||
    locLower.includes("worldwide") ||
    locLower.includes("anywhere");

  return isRemote;
}

export type MatchClassification =
  | "Excellent Match"
  | "Good Match"
  | "Average Match"
  | "Low Match";

export function classifyMatchScore(score: number): MatchClassification {
  if (score >= 90) return "Excellent Match";
  if (score >= 75) return "Good Match";
  if (score >= 60) return "Average Match";
  return "Low Match";
}

export interface MatchWeightConfig {
  requiredSkills: number;
  experience: number;
  titleRelevance: number;
  locationWorkMode: number;
  salary: number;
  preferredSkills: number;
}

export const DEFAULT_MATCH_WEIGHTS: MatchWeightConfig = {
  requiredSkills: 35,
  experience: 25,
  titleRelevance: 15,
  locationWorkMode: 10,
  salary: 10,
  preferredSkills: 5,
};

export function scoreDiscoveredJob(params: {
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  skills: string[];
  experienceMinYears: number | null;
  salaryMin?: number;
  salaryMax?: number;
  minMatchScore?: number;
  weights?: Partial<MatchWeightConfig>;
  preferences?: UserDiscoveryPreferences;
}): {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  experienceCompatible: boolean;
  matchExplanation: string;
  eligible: boolean;
} {
  const prefs = params.preferences ?? DEFAULT_USER_PREFERENCES;
  const w: MatchWeightConfig = {
    ...DEFAULT_MATCH_WEIGHTS,
    ...params.weights,
  };
  const titleLower = params.title.toLowerCase();
  const locLower = params.location.toLowerCase();

  // 1. Required skills (35%) & Preferred skills (5%)
  const jobSkillsLower = new Set(params.skills.map((s) => s.toLowerCase()));
  const matchedSkills = prefs.skills.filter((s) =>
    jobSkillsLower.has(s.toLowerCase())
  );
  const missingSkills = prefs.skills
    .slice(0, 6)
    .filter((s) => !jobSkillsLower.has(s.toLowerCase()));

  const skillRatio =
    params.skills.length > 0
      ? Math.min(1, matchedSkills.length / Math.max(1, Math.min(4, params.skills.length)))
      : 0.5;
  const requiredSkillsPts = Math.round(w.requiredSkills * skillRatio);
  const preferredSkillsPts =
    matchedSkills.length >= 2 ? w.preferredSkills : matchedSkills.length === 1 ? Math.round(w.preferredSkills * 0.5) : 0;

  // 2. Experience compatibility (25%)
  let experienceCompatible = true;
  let experiencePts = Math.round(w.experience * 0.85);
  if (params.experienceMinYears !== null) {
    if (params.experienceMinYears <= prefs.experienceYears + 0.5) {
      experiencePts = w.experience;
      experienceCompatible = true;
    } else if (params.experienceMinYears <= prefs.experienceYears + 1.5) {
      experiencePts = Math.round(w.experience * 0.6);
      experienceCompatible = true;
    } else {
      experiencePts = 0;
      experienceCompatible = false;
    }
  }

  // 3. Job title relevance (15%)
  const titlePts =
    /react|next\.?js|frontend|front-end|node\.?js|mern|full[- ]?stack|junior software/i.test(
      titleLower
    )
      ? w.titleRelevance
      : /software|engineer|developer/i.test(titleLower)
        ? Math.round(w.titleRelevance * 0.65)
        : Math.round(w.titleRelevance * 0.25);

  // 4. Location & Work mode (10%)
  const locationPts =
    locLower.includes("surat") || locLower.includes("ahmedabad")
      ? w.locationWorkMode
      : locLower.includes("india") || params.workMode === "REMOTE"
        ? Math.round(w.locationWorkMode * 0.9)
        : Math.round(w.locationWorkMode * 0.5);

  // 5. Salary compatibility (10%)
  let salaryPts = Math.round(w.salary * 0.6);
  if (params.salaryMax !== undefined) {
    salaryPts =
      params.salaryMax >= prefs.expectedSalaryMinInr
        ? w.salary
        : Math.round(w.salary * 0.3);
  }

  const rawScore =
    requiredSkillsPts +
    experiencePts +
    titlePts +
    locationPts +
    salaryPts +
    preferredSkillsPts;

  const matchScore = Math.max(20, Math.min(99, rawScore));
  const threshold = params.minMatchScore ?? 75;
  const eligible = matchScore >= threshold && experienceCompatible;

  const matchExplanation = `${matchedSkills.length} matched skills (${requiredSkillsPts + preferredSkillsPts}/${w.requiredSkills + w.preferredSkills} pts), experience ${experienceCompatible ? "compatible" : "above target"} (${experiencePts}/${w.experience} pts), title (${titlePts}/${w.titleRelevance} pts), location/mode (${locationPts}/${w.locationWorkMode} pts).`;

  return {
    matchScore,
    matchedSkills,
    missingSkills,
    experienceCompatible,
    matchExplanation,
    eligible,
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
