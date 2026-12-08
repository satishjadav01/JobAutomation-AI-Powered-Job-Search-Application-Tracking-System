import { WorkMode } from "@prisma/client";
import { env } from "../../config/env";
import {
  extractExperience,
  extractInrSalary,
  extractSkills,
  isRelevantRoleAndLocation,
  stripHtml,
} from "./matcher";

export interface NormalizedDiscoveredJob {
  externalId: string;
  source: string;
  sourceUrl: string;
  title: string;
  companyName: string;
  companyWebsite?: string;
  location: string;
  country?: string;
  workMode: WorkMode;
  employmentType: string;
  experienceRequired?: string;
  experienceMinYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryDisplay?: string;
  skills: string[];
  description: string;
  postedAt: Date;
}

export type SourceHealthStatus =
  | "ACTIVE"
  | "CONFIGURATION_MISSING"
  | "RATE_LIMITED"
  | "API_ERROR"
  | "NO_RESULTS"
  | "DISABLED";

export interface SourceStatus {
  sourceId: string;
  sourceName: string;
  category: "company_career_page" | "public_job_api" | "authorized_keyed_api";
  status: "available" | "unavailable";
  health?: SourceHealthStatus;
  fetchedCount: number;
  relevantCount: number;
  rejectedCount?: number;
  httpStatus?: number;
  rateLimited?: boolean;
  reason?: string;
}

export function resolveSourceHealth(s: SourceStatus): SourceHealthStatus {
  if (s.health) return s.health;
  if (s.status === "available") {
    return s.fetchedCount > 0 ? "ACTIVE" : "NO_RESULTS";
  }
  const reason = (s.reason ?? "").toLowerCase();
  if (reason.includes("missing") || reason.includes("not configured")) {
    return "CONFIGURATION_MISSING";
  }
  if (s.rateLimited || reason.includes("429") || reason.includes("rate limit")) {
    return "RATE_LIMITED";
  }
  return "API_ERROR";
}

function classifyHttpError(err: unknown): {
  health: SourceHealthStatus;
  httpStatus?: number;
  rateLimited: boolean;
  message: string;
} {
  const message = err instanceof Error ? err.message : String(err);
  const statusMatch = message.match(/HTTP\s+(\d{3})/i);
  const httpStatus = statusMatch ? Number(statusMatch[1]) : undefined;
  const rateLimited = httpStatus === 429;
  const health: SourceHealthStatus = rateLimited ? "RATE_LIMITED" : "API_ERROR";
  return { health, httpStatus, rateLimited, message };
}

export interface SourceFetchResult {
  status: SourceStatus;
  jobs: NormalizedDiscoveredJob[];
}

const FETCH_TIMEOUT_MS = 10000;

export function inferCountryFromLocation(location: string): string {
  const lower = location.toLowerCase();
  if (
    lower.includes("india") ||
    lower.includes("surat") ||
    lower.includes("ahmedabad") ||
    lower.includes("bengaluru") ||
    lower.includes("bangalore") ||
    lower.includes("pune") ||
    lower.includes("hyderabad") ||
    lower.includes("mumbai") ||
    lower.includes("delhi") ||
    lower.includes("gujarat")
  ) {
    return "India";
  }
  if (lower.includes("united states") || lower.includes("usa") || /\b[A-Z]{2}\b/.test(location)) {
    return "United States";
  }
  if (lower.includes("united kingdom") || lower.includes("london") || lower.includes("uk")) {
    return "United Kingdom";
  }
  if (lower.includes("canada") || lower.includes("toronto") || lower.includes("vancouver")) {
    return "Canada";
  }
  if (lower.includes("germany") || lower.includes("berlin") || lower.includes("munich")) {
    return "Germany";
  }
  if (lower.includes("remote")) {
    return "Worldwide";
  }
  return "Global";
}

async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  maxRetries = 2
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          "User-Agent": "JobPilot-AI/1.0",
          ...(init?.headers ?? {}),
        },
      });
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`HTTP ${response.status} from ${url}`);
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${url}`);
      }
      return (await response.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

function inferWorkMode(location: string, text = ""): WorkMode {
  const combined = `${location} ${text}`.toLowerCase();
  if (combined.includes("remote") || combined.includes("work from home")) {
    return WorkMode.REMOTE;
  }
  if (combined.includes("hybrid")) {
    return WorkMode.HYBRID;
  }
  return WorkMode.ONSITE;
}

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt: number;
  descriptionPlain?: string;
  description?: string;
  categories?: {
    location?: string;
    commitment?: string;
    team?: string;
  };
  workplaceType?: string;
}

export async function fetchLeverCareerBoard(
  slug: string,
  companyName: string
): Promise<SourceFetchResult> {
  const sourceId = `lever:${slug}`;
  const sourceName = `${companyName} Careers (Lever)`;
  try {
    const postings = await fetchJson<LeverPosting[]>(
      `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`
    );

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const post of postings) {
      const location = post.categories?.location?.trim() || "India";
      const description = stripHtml(post.descriptionPlain || post.description);
      const workMode =
        post.workplaceType === "remote"
          ? WorkMode.REMOTE
          : post.workplaceType === "hybrid"
            ? WorkMode.HYBRID
            : inferWorkMode(location, description);

      if (
        !isRelevantRoleAndLocation({
          title: post.text,
          location,
          workMode,
          description,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${post.text} ${description}`);
      const sal = extractInrSalary(description);
      const skills = extractSkills(`${post.text} ${description}`);

      jobs.push({
        externalId: post.id,
        source: `Lever:${companyName}`,
        sourceUrl: post.hostedUrl,
        title: post.text,
        companyName,
        location,
        workMode,
        employmentType: post.categories?.commitment || "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        salaryMin: sal.minInr,
        salaryMax: sal.maxInr,
        salaryDisplay: sal.display,
        skills,
        description: description.slice(0, 4000),
        postedAt: post.createdAt ? new Date(post.createdAt) : new Date(),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "available",
        fetchedCount: postings.length,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason: err instanceof Error ? err.message : "Failed to query Lever API",
      },
      jobs: [],
    };
  }
}

interface GreenhouseResponse {
  jobs: {
    id: number;
    title: string;
    absolute_url: string;
    updated_at?: string;
    first_published?: string;
    location?: { name?: string };
    content?: string;
  }[];
}

export async function fetchGreenhouseCareerBoard(
  boardToken: string,
  companyName: string
): Promise<SourceFetchResult> {
  const sourceId = `greenhouse:${boardToken}`;
  const sourceName = `${companyName} Careers (Greenhouse)`;
  try {
    const res = await fetchJson<GreenhouseResponse>(
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`
    );

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const item of res.jobs ?? []) {
      const location = item.location?.name?.trim() || "India";
      const description = stripHtml(item.content);
      const workMode = inferWorkMode(location, description);

      if (
        !isRelevantRoleAndLocation({
          title: item.title,
          location,
          workMode,
          description,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${item.title} ${description}`);
      const sal = extractInrSalary(description);
      const skills = extractSkills(`${item.title} ${description}`);
      const postedIso = item.first_published || item.updated_at;

      jobs.push({
        externalId: String(item.id),
        source: `Greenhouse:${companyName}`,
        sourceUrl: item.absolute_url,
        title: item.title,
        companyName,
        location,
        workMode,
        employmentType: "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        salaryMin: sal.minInr,
        salaryMax: sal.maxInr,
        salaryDisplay: sal.display,
        skills,
        description: description.slice(0, 4000),
        postedAt: postedIso ? new Date(postedIso) : new Date(),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "available",
        fetchedCount: res.jobs?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          err instanceof Error ? err.message : "Failed to query Greenhouse API",
      },
      jobs: [],
    };
  }
}

interface RemotiveResponse {
  jobs: {
    id: number;
    url: string;
    title: string;
    company_name: string;
    job_type?: string;
    publication_date: string;
    candidate_required_location?: string;
    salary?: string;
    description?: string;
    tags?: string[];
  }[];
}

export async function fetchRemotiveJobs(): Promise<SourceFetchResult> {
  const sourceId = "remotive";
  const sourceName = "Remotive Public Jobs API";
  try {
    const res = await fetchJson<RemotiveResponse>(
      "https://remotive.com/api/remote-jobs?category=software-dev&limit=50"
    );

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const item of res.jobs ?? []) {
      const location =
        item.candidate_required_location?.trim() || "Remote (Worldwide)";
      const locLower = location.toLowerCase();
      const accessibleFromIndia =
        locLower.includes("worldwide") ||
        locLower.includes("anywhere") ||
        locLower.includes("india") ||
        locLower.includes("apac") ||
        locLower.includes("asia");

      if (!accessibleFromIndia) continue;

      const description = stripHtml(item.description);
      if (
        !isRelevantRoleAndLocation({
          title: item.title,
          location: `Remote (${location})`,
          workMode: WorkMode.REMOTE,
          description,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${item.title} ${description}`);
      const skills = Array.from(
        new Set([
          ...extractSkills(`${item.title} ${description}`),
          ...(item.tags ?? []).slice(0, 5),
        ])
      );

      jobs.push({
        externalId: String(item.id),
        source: "Remotive",
        sourceUrl: item.url,
        title: item.title,
        companyName: item.company_name,
        location: `Remote (${location})`,
        workMode: WorkMode.REMOTE,
        employmentType: item.job_type || "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        salaryDisplay: item.salary?.trim() || undefined,
        skills,
        description: description.slice(0, 4000),
        postedAt: new Date(item.publication_date),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "available",
        fetchedCount: res.jobs?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          err instanceof Error ? err.message : "Failed to query Remotive API",
      },
      jobs: [],
    };
  }
}

interface ArbeitnowResponse {
  data: {
    slug: string;
    company_name: string;
    title: string;
    description: string;
    remote: boolean;
    url: string;
    tags: string[];
    location: string;
    created_at: number;
  }[];
}

export async function fetchArbeitnowJobs(): Promise<SourceFetchResult> {
  const sourceId = "arbeitnow";
  const sourceName = "Arbeitnow Public Job Board API";
  try {
    const res = await fetchJson<ArbeitnowResponse>(
      "https://www.arbeitnow.com/api/job-board-api"
    );

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const item of res.data ?? []) {
      const location = item.remote
        ? `Remote (${item.location || "Global"})`
        : item.location || "Unknown";
      const workMode = item.remote ? WorkMode.REMOTE : WorkMode.ONSITE;
      const locLower = location.toLowerCase();

      // Keep only Remote or India-based roles
      if (!item.remote && !locLower.includes("india")) continue;

      const description = stripHtml(item.description);
      if (
        !isRelevantRoleAndLocation({
          title: item.title,
          location,
          workMode,
          description,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${item.title} ${description}`);
      const skills = Array.from(
        new Set([
          ...extractSkills(`${item.title} ${description}`),
          ...(item.tags ?? []).slice(0, 5),
        ])
      );

      jobs.push({
        externalId: item.slug,
        source: "Arbeitnow",
        sourceUrl: item.url,
        title: item.title,
        companyName: item.company_name,
        location,
        workMode,
        employmentType: "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        skills,
        description: description.slice(0, 4000),
        postedAt: new Date(item.created_at * 1000),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "available",
        fetchedCount: res.data?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          err instanceof Error ? err.message : "Failed to query Arbeitnow API",
      },
      jobs: [],
    };
  }
}

interface AdzunaResponse {
  results: {
    id: string;
    title: string;
    description: string;
    redirect_url: string;
    created: string;
    salary_min?: number;
    salary_max?: number;
    company?: { display_name?: string };
    location?: { display_name?: string };
  }[];
}

export async function fetchAdzunaIndiaJobs(): Promise<SourceFetchResult> {
  const sourceId = "adzuna-in";
  const sourceName = "Adzuna India Jobs API (Surat & India)";

  if (!env.ADZUNA_APP_ID || !env.ADZUNA_APP_KEY) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          "Missing ADZUNA_APP_ID and ADZUNA_APP_KEY in backend/.env (no fake jobs generated).",
      },
      jobs: [],
    };
  }

  try {
    const query = encodeURIComponent(
      "React Next.js Node.js Frontend Full Stack Developer"
    );
    const url = `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${encodeURIComponent(env.ADZUNA_APP_ID)}&app_key=${encodeURIComponent(env.ADZUNA_APP_KEY)}&results_per_page=25&what_or=${query}&salary_min=300000`;
    const res = await fetchJson<AdzunaResponse>(url);

    const jobs: NormalizedDiscoveredJob[] = (res.results ?? []).map((item) => {
      const location = item.location?.display_name || "India";
      const description = stripHtml(item.description);
      const workMode = inferWorkMode(location, description);
      const exp = extractExperience(`${item.title} ${description}`);
      const salMin = item.salary_min ? Math.round(item.salary_min) : undefined;
      const salMax = item.salary_max ? Math.round(item.salary_max) : undefined;
      const salaryDisplay =
        salMin && salMax
          ? `₹${(salMin / 100000).toFixed(1)}–${(salMax / 100000).toFixed(1)} LPA`
          : undefined;

      return {
        externalId: String(item.id),
        source: "Adzuna India",
        sourceUrl: item.redirect_url,
        title: stripHtml(item.title),
        companyName: item.company?.display_name || "Confidential",
        location,
        workMode,
        employmentType: "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        salaryMin: salMin,
        salaryMax: salMax,
        salaryDisplay,
        skills: extractSkills(`${item.title} ${description}`),
        description: description.slice(0, 4000),
        postedAt: new Date(item.created),
      };
    });

    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "available",
        fetchedCount: res.results?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          err instanceof Error ? err.message : "Failed to query Adzuna India API",
      },
      jobs: [],
    };
  }
}

interface JSearchResponse {
  data?: {
    job_id: string;
    job_title: string;
    employer_name: string;
    employer_website?: string;
    job_apply_link: string;
    job_description?: string;
    job_is_remote?: boolean;
    job_city?: string;
    job_state?: string;
    job_country?: string;
    job_posted_at_datetime_utc?: string;
    job_min_salary?: number;
    job_max_salary?: number;
  }[];
}

export async function fetchJSearchJobs(): Promise<SourceFetchResult> {
  const sourceId = "jsearch-rapidapi";
  const sourceName = "JSearch Jobs API (RapidAPI)";

  if (!env.RAPIDAPI_KEY) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          "Missing RAPIDAPI_KEY in backend/.env (no fake jobs generated).",
      },
      jobs: [],
    };
  }

  try {
    const query = encodeURIComponent(
      "React OR Next.js OR Node.js OR MERN developer in Surat OR Remote India"
    );
    const res = await fetchJson<JSearchResponse>(
      `https://jsearch.p.rapidapi.com/search?query=${query}&page=1&num_pages=1&date_posted=today`,
      {
        headers: {
          "x-rapidapi-key": env.RAPIDAPI_KEY,
          "x-rapidapi-host": "jsearch.p.rapidapi.com",
        },
      }
    );

    const jobs: NormalizedDiscoveredJob[] = (res.data ?? []).map((item) => {
      const locationParts = [item.job_city, item.job_state, item.job_country]
        .filter(Boolean)
        .join(", ");
      const location = item.job_is_remote
        ? `Remote (${locationParts || "India"})`
        : locationParts || "India";
      const description = stripHtml(item.job_description);
      const exp = extractExperience(`${item.job_title} ${description}`);

      return {
        externalId: item.job_id,
        source: "JSearch",
        sourceUrl: item.job_apply_link,
        title: item.job_title,
        companyName: item.employer_name,
        companyWebsite: item.employer_website,
        location,
        workMode: item.job_is_remote ? WorkMode.REMOTE : WorkMode.ONSITE,
        employmentType: "Full-time",
        experienceRequired: exp.label ?? "1.5+ years",
        experienceMinYears: exp.minYears ?? undefined,
        salaryMin: item.job_min_salary,
        salaryMax: item.job_max_salary,
        skills: extractSkills(`${item.job_title} ${description}`),
        description: description.slice(0, 4000),
        postedAt: item.job_posted_at_datetime_utc
          ? new Date(item.job_posted_at_datetime_utc)
          : new Date(),
      };
    });

    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "available",
        fetchedCount: res.data?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          err instanceof Error ? err.message : "Failed to query JSearch API",
      },
      jobs: [],
    };
  }
}

export async function fetchAshbyCareerBoard(
  orgSlug: string,
  companyName: string
): Promise<SourceFetchResult> {
  const sourceId = `ashby:${orgSlug}`;
  const sourceName = `${companyName} Careers (Ashby)`;
  try {
    const res = await fetchJson<{
      jobs?: Array<{
        id: string;
        title: string;
        location?: string;
        isRemote?: boolean;
        employmentType?: string;
        jobUrl?: string;
        applyUrl?: string;
        descriptionPlain?: string;
        publishedAt?: string;
      }>;
    }>(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(orgSlug)}`
    );

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const item of res.jobs ?? []) {
      const location = item.isRemote
        ? `Remote (${item.location || "Worldwide"})`
        : item.location || "Worldwide";
      const description = stripHtml(item.descriptionPlain);
      const workMode = item.isRemote
        ? WorkMode.REMOTE
        : inferWorkMode(location, description);

      if (
        !isRelevantRoleAndLocation({
          title: item.title,
          location,
          workMode,
          description,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${item.title} ${description}`);
      const sal = extractInrSalary(description);
      jobs.push({
        externalId: item.id,
        source: sourceName,
        sourceUrl: item.jobUrl ?? item.applyUrl ?? `https://jobs.ashbyhq.com/${orgSlug}/${item.id}`,
        title: item.title,
        companyName,
        location,
        country: inferCountryFromLocation(location),
        workMode,
        employmentType: item.employmentType || "Full-time",
        experienceRequired: exp.label ?? undefined,
        experienceMinYears: exp.minYears ?? undefined,
        salaryMin: sal.minInr,
        salaryMax: sal.maxInr,
        salaryDisplay: sal.display,
        skills: extractSkills(`${item.title} ${description}`),
        description: description.slice(0, 4000),
        postedAt: item.publishedAt ? new Date(item.publishedAt) : new Date(),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "available",
        fetchedCount: res.jobs?.length ?? 0,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "company_career_page",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason: err instanceof Error ? err.message : "Failed to fetch Ashby board",
      },
      jobs: [],
    };
  }
}

export async function fetchUsaJobs(): Promise<SourceFetchResult> {
  const sourceId = "usajobs";
  const sourceName = "USAJOBS Official API";
  if (!env.USAJOBS_API_KEY || !env.USAJOBS_USER_AGENT) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          "Missing USAJOBS_API_KEY or USAJOBS_USER_AGENT in backend/.env (no fake jobs generated).",
      },
      jobs: [],
    };
  }

  try {
    const res = await fetchJson<{
      SearchResult?: {
        SearchResultItems?: Array<{
          MatchedObjectId: string;
          MatchedObjectDescriptor?: {
            PositionTitle?: string;
            OrganizationName?: string;
            PositionURI?: string;
            PositionLocationDisplay?: string;
            PublicationStartDate?: string;
            QualificationSummary?: string;
            PositionRemuneration?: Array<{ MinimumRange?: string; MaximumRange?: string }>;
          };
        }>;
      };
    }>(
      "https://data.usajobs.gov/api/search?Keyword=Software%20Developer&ResultsPerPage=25",
      {
        headers: {
          "Authorization-Key": env.USAJOBS_API_KEY,
          "User-Agent": env.USAJOBS_USER_AGENT,
        },
      }
    );

    const items = res.SearchResult?.SearchResultItems ?? [];
    const jobs: NormalizedDiscoveredJob[] = items.map((item) => {
      const d = item.MatchedObjectDescriptor ?? {};
      const location = d.PositionLocationDisplay || "United States";
      const description = stripHtml(d.QualificationSummary);
      const minSal = d.PositionRemuneration?.[0]?.MinimumRange
        ? Math.round(Number(d.PositionRemuneration[0].MinimumRange))
        : undefined;
      const maxSal = d.PositionRemuneration?.[0]?.MaximumRange
        ? Math.round(Number(d.PositionRemuneration[0].MaximumRange))
        : undefined;

      return {
        externalId: item.MatchedObjectId,
        source: "USAJOBS",
        sourceUrl: d.PositionURI ?? "https://www.usajobs.gov",
        title: d.PositionTitle ?? "Software Developer",
        companyName: d.OrganizationName ?? "US Federal Agency",
        location,
        country: "United States",
        workMode: inferWorkMode(location, description),
        employmentType: "Full-time",
        skills: extractSkills(`${d.PositionTitle ?? ""} ${description}`),
        salaryMin: minSal,
        salaryMax: maxSal,
        description: description.slice(0, 4000),
        postedAt: d.PublicationStartDate
          ? new Date(d.PublicationStartDate)
          : new Date(),
      };
    });

    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "available",
        fetchedCount: items.length,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason: err instanceof Error ? err.message : "Failed to query USAJOBS API",
      },
      jobs: [],
    };
  }
}

export async function fetchJoobleJobs(): Promise<SourceFetchResult> {
  const sourceId = "jooble";
  const sourceName = "Jooble Global Jobs API";
  if (!env.JOOBLE_API_KEY) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason:
          "Missing JOOBLE_API_KEY in backend/.env (no fake jobs generated).",
      },
      jobs: [],
    };
  }

  try {
    const res = await fetchJson<{
      jobs?: Array<{
        id?: string | number;
        title?: string;
        location?: string;
        snippet?: string;
        salary?: string;
        source?: string;
        type?: string;
        link?: string;
        company?: string;
        updated?: string;
      }>;
    }>(`https://jooble.org/api/${encodeURIComponent(env.JOOBLE_API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        keywords: "React Next.js Node.js Full Stack Developer",
        location: "India",
        page: 1,
      }),
    });

    const items = res.jobs ?? [];
    const jobs: NormalizedDiscoveredJob[] = items.map((item, idx) => {
      const location = item.location || "India";
      const description = stripHtml(item.snippet);
      const exp = extractExperience(`${item.title ?? ""} ${description}`);
      return {
        externalId: String(item.id ?? `jooble-${idx}`),
        source: "Jooble",
        sourceUrl: item.link ?? "https://jooble.org",
        title: item.title ?? "Software Developer",
        companyName: item.company || item.source || "Employer",
        location,
        country: inferCountryFromLocation(location),
        workMode: inferWorkMode(location, description),
        employmentType: item.type || "Full-time",
        experienceRequired: exp.label ?? undefined,
        experienceMinYears: exp.minYears ?? undefined,
        salaryDisplay: item.salary || undefined,
        skills: extractSkills(`${item.title ?? ""} ${description}`),
        description: description.slice(0, 4000),
        postedAt: item.updated ? new Date(item.updated) : new Date(),
      };
    });

    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "available",
        fetchedCount: items.length,
        relevantCount: jobs.length,
      },
      jobs,
    };
  } catch (err) {
    return {
      status: {
        sourceId,
        sourceName,
        category: "authorized_keyed_api",
        status: "unavailable",
        fetchedCount: 0,
        relevantCount: 0,
        reason: err instanceof Error ? err.message : "Failed to query Jooble API",
      },
      jobs: [],
    };
  }
}

interface TheMuseResponse {
  results?: Array<{
    id?: number;
    name?: string;
    contents?: string;
    publication_date?: string;
    locations?: Array<{ name?: string }>;
    company?: { name?: string };
    refs?: { landing_page?: string };
    levels?: Array<{ name?: string }>;
  }>;
  page_count?: number;
}

export async function fetchTheMuseJobs(): Promise<SourceFetchResult> {
  const sourceId = "themuse";
  const sourceName = "The Muse API v2";
  try {
    const allResults: NonNullable<TheMuseResponse["results"]> = [];
    for (let page = 0; page < 2; page++) {
      const qs = new URLSearchParams({
        category: "Software Engineering",
        page: String(page),
        ...(env.THEMUSE_API_KEY ? { api_key: env.THEMUSE_API_KEY } : {}),
      });
      const res = await fetchJson<TheMuseResponse>(
        `https://www.themuse.com/api/public/jobs?${qs.toString()}`
      );
      const batch = res.results ?? [];
      allResults.push(...batch);
      if (batch.length === 0 || (res.page_count !== undefined && page + 1 >= res.page_count)) {
        break;
      }
    }

    const jobs: NormalizedDiscoveredJob[] = [];
    for (const item of allResults) {
      if (!item.name || !item.refs?.landing_page) continue;
      const loc =
        item.locations?.map((l) => l.name).filter(Boolean).join(", ") ||
        "Remote";
      const desc = stripHtml(item.contents ?? "");
      const workMode = inferWorkMode(loc, `${item.name} ${desc}`);
      if (
        !isRelevantRoleAndLocation({
          title: item.name,
          location: loc,
          workMode,
          description: desc,
        })
      ) {
        continue;
      }

      const exp = extractExperience(`${item.levels?.[0]?.name ?? ""} ${desc}`);
      jobs.push({
        externalId: String(item.id ?? item.refs.landing_page),
        source: "TheMuse",
        sourceUrl: item.refs.landing_page,
        title: item.name,
        companyName: item.company?.name ?? "Company via The Muse",
        location: loc,
        country: inferCountryFromLocation(loc),
        workMode,
        employmentType: "FULL_TIME",
        experienceRequired: exp.label ?? item.levels?.[0]?.name,
        experienceMinYears: exp.minYears ?? undefined,
        skills: extractSkills(`${item.name} ${desc}`),
        description: desc || item.name,
        postedAt: item.publication_date
          ? new Date(item.publication_date)
          : new Date(),
      });
    }

    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "available",
        health: allResults.length > 0 ? "ACTIVE" : "NO_RESULTS",
        httpStatus: 200,
        fetchedCount: allResults.length,
        relevantCount: jobs.length,
        rejectedCount: Math.max(0, allResults.length - jobs.length),
      },
      jobs,
    };
  } catch (err) {
    const info = classifyHttpError(err);
    const isForbiddenWithoutKey = info.httpStatus === 403 && !env.THEMUSE_API_KEY;
    return {
      status: {
        sourceId,
        sourceName,
        category: "public_job_api",
        status: "unavailable",
        health: isForbiddenWithoutKey ? "CONFIGURATION_MISSING" : info.health,
        httpStatus: info.httpStatus,
        rateLimited: info.rateLimited,
        fetchedCount: 0,
        relevantCount: 0,
        rejectedCount: 0,
        reason: isForbiddenWithoutKey
          ? "The Muse returned HTTP 403 without THEMUSE_API_KEY configured."
          : info.message,
      },
      jobs: [],
    };
  }
}

export async function fetchAllAuthorizedSources(
  customBoards?: { provider: "lever" | "greenhouse"; token: string; name: string }[]
): Promise<SourceFetchResult[]> {
  const tasks: Promise<SourceFetchResult>[] = [
    fetchLeverCareerBoard("meesho", "Meesho"),
    fetchLeverCareerBoard("cred", "CRED"),
    fetchLeverCareerBoard("fampay", "FamPay"),
    fetchGreenhouseCareerBoard("razorpaysoftwareprivatelimited", "Razorpay"),
    fetchAshbyCareerBoard("linear", "Linear"),
    fetchRemotiveJobs(),
    fetchArbeitnowJobs(),
    fetchTheMuseJobs(),
    fetchAdzunaIndiaJobs(),
    fetchJSearchJobs(),
    fetchUsaJobs(),
    fetchJoobleJobs(),
  ];

  if (customBoards) {
    for (const board of customBoards) {
      tasks.push(
        board.provider === "lever"
          ? fetchLeverCareerBoard(board.token, board.name)
          : fetchGreenhouseCareerBoard(board.token, board.name)
      );
    }
  }

  return Promise.all(tasks);
}
