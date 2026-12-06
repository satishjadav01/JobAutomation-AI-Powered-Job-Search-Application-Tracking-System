"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  LogIn,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface JobRecord {
  id: string;
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  employmentType: string;
  experienceRequired?: string | null;
  experienceMinYears?: number | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryDisplay?: string | null;
  skills: string[];
  source: string;
  sourceUrl?: string | null;
  status: "NEW" | "SHORTLISTED" | "APPLIED" | "ARCHIVED";
  isSaved: boolean;
  postedAt: string;
  postedWithin24h: boolean;
  company: { name: string };
  jobMatches: { matchScore: number; matchedSkills: string[] }[];
  applications?: { id: string; status: string }[];
}

interface SourceStatus {
  sourceId: string;
  sourceName: string;
  category: string;
  status: "available" | "unavailable";
  fetchedCount: number;
  relevantCount: number;
  reason?: string;
}

interface SchedulerStatus {
  available: boolean;
  status: "connected" | "unavailable";
  workerStatus?: "running" | "idle" | "unavailable";
  queueName: string;
  cron: string;
  timezone?: string;
  frequencyLabel?: string;
  activeSchedulersCount?: number;
  failedJobsCount?: number;
  nextRunAt?: string | null;
  reason?: string;
}

interface DiscoveryStatusPayload {
  scheduler: SchedulerStatus;
  autoDiscoverJobs?: boolean;
  last24HoursStoredCount: number;
  latestRun: {
    id: string;
    totalFetched: number;
    newJobsInserted: number;
    duplicatesSkipped: number;
    last24HoursCount: number;
    queuedApplications?: number;
    autoSubmittedCount?: number;
    recruiterEmailsSent?: number;
    createdAt: string;
  } | null;
  sources: SourceStatus[];
}

interface DiscoveryRunResponse {
  runId: string;
  totalFetched: number;
  newJobsInserted: number;
  duplicatesSkipped: number;
  last24HoursCount: number;
  sourceStatuses: SourceStatus[];
  scheduler: SchedulerStatus;
}

interface ResumeOption {
  id: string;
  title: string;
  fileName: string;
  isPrimary: boolean;
}

const SKILL_FILTERS = [
  "All",
  "React",
  "Next.js",
  "Node.js",
  "TypeScript",
  "JavaScript",
  "MongoDB",
  "Express",
];

const LOCATION_FILTERS = [
  { label: "All Locations", value: "" },
  { label: "Surat, Gujarat", value: "Surat" },
  { label: "Remote India", value: "Remote India" },
  { label: "Bengaluru", value: "Bengaluru" },
  { label: "Pune", value: "Pune" },
  { label: "Hyderabad", value: "Hyderabad" },
  { label: "Ahmedabad", value: "Ahmedabad" },
  { label: "Mumbai", value: "Mumbai" },
];

export function JobDiscoveryView() {
  const { user, isLoading: authLoading } = useAuth();

  const [jobs, setJobs] = React.useState<JobRecord[]>([]);
  const [resumes, setResumes] = React.useState<ResumeOption[]>([]);
  const [discoveryStatus, setDiscoveryStatus] =
    React.useState<DiscoveryStatusPayload | null>(null);
  const [last24HoursCount, setLast24HoursCount] = React.useState(0);

  const [loading, setLoading] = React.useState(false);
  const [discovering, setDiscovering] = React.useState(false);
  const [applyingJobId, setApplyingJobId] = React.useState<string | null>(null);
  const [showSources, setShowSources] = React.useState(true);
  const [showCreate, setShowCreate] = React.useState(false);

  const [bannerMessage, setBannerMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState("");
  const [selectedSkill, setSelectedSkill] = React.useState("All");
  const [locationFilter, setLocationFilter] = React.useState("");
  const [maxExperience, setMaxExperience] = React.useState("");
  const [minSalary, setMinSalary] = React.useState("");
  const [last24hOnly, setLast24hOnly] = React.useState(false);
  const [savedOnly, setSavedOnly] = React.useState(false);

  // Manual create form
  const [title, setTitle] = React.useState("");
  const [companyName, setCompanyName] = React.useState("");
  const [location, setLocation] = React.useState("Surat, Gujarat");
  const [newWorkMode, setNewWorkMode] = React.useState<
    "REMOTE" | "HYBRID" | "ONSITE"
  >("ONSITE");
  const [salaryDisplay, setSalaryDisplay] = React.useState("₹3.5–4 LPA");
  const [experienceRequired, setExperienceRequired] =
    React.useState("1.5+ years");
  const [sourceUrl, setSourceUrl] = React.useState("");
  const [matchScore, setMatchScore] = React.useState("90");

  const loadJobs = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (selectedSkill !== "All") params.set("skills", selectedSkill);
      if (locationFilter) params.set("location", locationFilter);
      if (maxExperience) params.set("maxExperience", maxExperience);
      if (minSalary) params.set("minSalary", minSalary);
      if (last24hOnly) params.set("last24h", "true");
      if (savedOnly) params.set("savedOnly", "true");

      const data = await apiRequest<{
        items: JobRecord[];
        last24HoursCount: number;
      }>(`/jobs?${params.toString()}`);
      setJobs(data.items);
      setLast24HoursCount(data.last24HoursCount);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load jobs."
      );
    } finally {
      setLoading(false);
    }
  }, [
    user,
    search,
    selectedSkill,
    locationFilter,
    maxExperience,
    minSalary,
    last24hOnly,
    savedOnly,
  ]);

  const loadMeta = React.useCallback(async () => {
    if (!user) return;
    try {
      const [statusData, resumeList] = await Promise.all([
        apiRequest<DiscoveryStatusPayload>("/jobs/discovery/status"),
        apiRequest<ResumeOption[]>("/profile/resumes"),
      ]);
      setDiscoveryStatus(statusData);
      setResumes(resumeList);
    } catch {
      // Non-fatal metadata load
    }
  }, [user]);

  React.useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  React.useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const handleManualRefresh = async () => {
    if (!user) return;
    setDiscovering(true);
    setError(null);
    setBannerMessage(null);
    try {
      const res = await apiRequest<DiscoveryRunResponse>("/jobs/discover", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setBannerMessage(
        `Discovery complete: ${res.newJobsInserted} new jobs stored, ${res.duplicatesSkipped} duplicates skipped (${res.last24HoursCount} posted in last 24h).`
      );
      await Promise.all([loadJobs(), loadMeta()]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Job discovery refresh failed."
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handleScheduleToggle = async () => {
    if (!user) return;
    setError(null);
    const nextEnabled = !(discoveryStatus?.autoDiscoverJobs ?? false);
    try {
      await apiRequest("/jobs/discovery/schedule", {
        method: "POST",
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      setBannerMessage(
        nextEnabled
          ? "Hourly BullMQ job discovery scheduled (0 * * * *)."
          : "Hourly BullMQ job discovery paused."
      );
      await loadMeta();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to update hourly BullMQ schedule."
      );
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title,
          companyName,
          location,
          workMode: newWorkMode,
          salaryDisplay: salaryDisplay || undefined,
          experienceRequired: experienceRequired || undefined,
          experienceMinYears: 1.5,
          skills: ["React", "Next.js", "Node.js"],
          sourceUrl: sourceUrl || undefined,
          matchScore: matchScore !== "" ? Number(matchScore) : undefined,
        }),
      });
      setTitle("");
      setCompanyName("");
      setSourceUrl("");
      setShowCreate(false);
      setBannerMessage("Manual job added to PostgreSQL.");
      await loadJobs();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create job."
      );
    }
  };

  const toggleSave = async (job: JobRecord) => {
    try {
      await apiRequest(`/jobs/${job.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isSaved: !job.isSaved }),
      });
      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, isSaved: !j.isSaved } : j))
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save job."
      );
    }
  };

  const handleApplyNow = async (job: JobRecord) => {
    setApplyingJobId(job.id);
    setError(null);
    try {
      const primaryResume =
        resumes.find((r) => r.isPrimary) ?? resumes[0] ?? undefined;
      const created = await apiRequest<{ id: string; status: string }>(
        "/applications/prepare",
        {
          method: "POST",
          body: JSON.stringify({
            jobId: job.id,
            resumeId: primaryResume?.id,
            requestedStatus: "PENDING_APPROVAL",
            employerResponse: "Prepared from Job Discovery — awaiting approval",
          }),
        }
      );
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                applications: [{ id: created.id, status: created.status }],
              }
            : j
        )
      );
      setBannerMessage(
        `Prepared application for ${job.title} at ${job.company.name} (Pending Approval). Open Applications to review, approve, and submit.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to apply to job."
      );
    } finally {
      setApplyingJobId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/jobs/${id}`, { method: "DELETE" });
      setJobs((prev) => prev.filter((j) => j.id !== id));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete job."
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Search & Discovery"
        description="Authorized career-page & public API job discovery tailored for React, Next.js, Node.js, MERN, and Full Stack roles (1.5+ yrs · Surat & India · ₹3–4 LPA)."
        actions={
          user ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCreate((v) => !v)}
              >
                <Plus className="h-4 w-4" />
                Add Manually
              </Button>
              <Button
                size="sm"
                onClick={() => void handleManualRefresh()}
                disabled={discovering}
              >
                {discovering ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Refreshing...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    Manual Refresh
                  </>
                )}
              </Button>
            </>
          ) : (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In to Discover Jobs
              </Link>
            </Button>
          )
        }
      />

      {bannerMessage ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {bannerMessage}
          </span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {!authLoading && !user ? (
        <EmptyState
          icon={Briefcase}
          title="Sign in to run Job Discovery"
          description="Sign in to fetch authorized job openings, filter by Surat / Remote India / skills / last 24 hours, save roles, and apply directly."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Preferences & Sources / BullMQ Scheduler Status */}
          <Card>
            <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">
                    Discovery Preferences & Integrations
                  </CardTitle>
                  <Badge variant="outline">1.5+ yrs exp</Badge>
                  <Badge variant="outline">₹3–4 LPA</Badge>
                  <Badge variant="outline">Surat · Remote India · India</Badge>
                </div>
                <CardDescription>
                  Unavailable APIs or schedulers are surfaced transparently with
                  zero fake listings.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleScheduleToggle()}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {discoveryStatus?.autoDiscoverJobs
                    ? "Disable Hourly Schedule"
                    : "Enable Hourly Schedule"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowSources((v) => !v)}
                >
                  {showSources ? "Hide Sources" : "Show Sources"}
                </Button>
              </div>
            </CardHeader>

            {showSources && discoveryStatus ? (
              <CardContent className="space-y-4 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/25 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    <span className="font-medium text-foreground">
                      {discoveryStatus.scheduler.frequencyLabel ?? "Every 1 Hour"} · BullMQ + Redis ({discoveryStatus.scheduler.cron} · {discoveryStatus.scheduler.timezone ?? "Asia/Kolkata"})
                    </span>
                    <Badge
                      variant={
                        discoveryStatus.scheduler.available
                          ? "success"
                          : "warning"
                      }
                    >
                      {discoveryStatus.scheduler.available
                        ? `Worker: ${discoveryStatus.scheduler.workerStatus ?? "running"}`
                        : "Unavailable"}
                    </Badge>
                  </div>
                  <span className="text-muted-foreground">
                    {discoveryStatus.scheduler.available
                      ? `Queue: ${discoveryStatus.scheduler.queueName}${discoveryStatus.scheduler.nextRunAt ? ` · Next run: ${new Date(discoveryStatus.scheduler.nextRunAt).toLocaleString("en-IN", { timeZone: discoveryStatus.scheduler.timezone ?? "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` : ""}`
                      : discoveryStatus.scheduler.reason}
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {discoveryStatus.sources.map((src) => (
                    <div
                      key={src.sourceId}
                      className="rounded-lg border bg-background/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">
                          {src.sourceName}
                        </span>
                        <Badge
                          variant={
                            src.status === "available"
                              ? "success"
                              : "destructive"
                          }
                          className="shrink-0 text-[10px]"
                        >
                          {src.status === "available"
                            ? "Available"
                            : "Unavailable"}
                        </Badge>
                      </div>
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        {src.status === "available"
                          ? `Fetched ${src.fetchedCount} · Matched ${src.relevantCount}`
                          : src.reason}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            ) : null}
          </Card>

          {showCreate ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add Job Manually</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={handleCreateManual}
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="job-title">Role</Label>
                    <Input
                      id="job-title"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="React.js / Next.js Developer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-company">Company Name</Label>
                    <Input
                      id="job-company"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Company"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-location">Location</Label>
                    <Input
                      id="job-location"
                      required
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-mode">Work Mode</Label>
                    <select
                      id="job-mode"
                      value={newWorkMode}
                      onChange={(e) =>
                        setNewWorkMode(
                          e.target.value as "REMOTE" | "HYBRID" | "ONSITE"
                        )
                      }
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="ONSITE">Onsite</option>
                      <option value="REMOTE">Remote</option>
                      <option value="HYBRID">Hybrid</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-salary">Salary</Label>
                    <Input
                      id="job-salary"
                      value={salaryDisplay}
                      onChange={(e) => setSalaryDisplay(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-exp">Experience</Label>
                    <Input
                      id="job-exp"
                      value={experienceRequired}
                      onChange={(e) => setExperienceRequired(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="job-url">Job URL</Label>
                    <Input
                      id="job-url"
                      type="url"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://company.com/careers/role"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-match">Match Score (%)</Label>
                    <Input
                      id="job-match"
                      type="number"
                      min={0}
                      max={100}
                      value={matchScore}
                      onChange={(e) => setMatchScore(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <Button type="submit" size="sm">
                      Save Job
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {/* Multi-Criteria Filters */}
          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search React, Next.js, Node.js, company..."
                    className="pl-8"
                  />
                </div>

                <select
                  aria-label="Filter by location"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  {LOCATION_FILTERS.map((loc) => (
                    <option key={loc.label} value={loc.value}>
                      {loc.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by max experience"
                  value={maxExperience}
                  onChange={(e) => setMaxExperience(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">All Experience</option>
                  <option value="2">0–2 yrs (1.5+ match)</option>
                  <option value="3">Up to 3 yrs</option>
                  <option value="5">Up to 5 yrs</option>
                </select>

                <select
                  aria-label="Filter by minimum salary"
                  value={minSalary}
                  onChange={(e) => setMinSalary(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">All Salaries</option>
                  <option value="300000">₹3 LPA+</option>
                  <option value="400000">₹4 LPA+</option>
                  <option value="600000">₹6 LPA+</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {SKILL_FILTERS.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => setSelectedSkill(skill)}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                        selectedSkill === skill
                          ? "border-primary bg-primary/15 text-foreground"
                          : "bg-muted/30 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {skill}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={last24hOnly ? "default" : "outline"}
                    onClick={() => setLast24hOnly((v) => !v)}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Last 24 Hours
                    <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px]">
                      {last24HoursCount}
                    </Badge>
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant={savedOnly ? "default" : "outline"}
                    onClick={() => setSavedOnly((v) => !v)}
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    Saved Only
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Discovered Jobs List */}
          {loading ? (
            <Card>
              <CardContent className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading jobs from PostgreSQL...
              </CardContent>
            </Card>
          ) : jobs.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No matching jobs in PostgreSQL yet"
              description="Click Manual Refresh above to pull live openings from authorized company career pages and public APIs, or adjust your filters."
              action={
                <Button size="sm" onClick={() => void handleManualRefresh()}>
                  <RefreshCw className="h-4 w-4" />
                  Run Job Discovery Now
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4">
              {jobs.map((job) => {
                const match = job.jobMatches[0]?.matchScore ?? 85;
                const alreadyApplied =
                  job.status === "APPLIED" ||
                  (job.applications && job.applications.length > 0);

                return (
                  <Card
                    key={job.id}
                    className="transition-colors hover:border-primary/40"
                  >
                    <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-foreground">
                            {job.title}
                          </h3>
                          {job.postedWithin24h ? (
                            <Badge variant="success" className="gap-1 text-[10px]">
                              <Clock className="h-3 w-3" />
                              Last 24h
                            </Badge>
                          ) : null}
                          <Badge variant="secondary">{job.source}</Badge>
                          <Badge variant="outline">{match}% match</Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {job.company.name}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {job.location} ({job.workMode})
                          </span>
                          <span>
                            Salary: {job.salaryDisplay ?? "Not disclosed"}
                          </span>
                          <span>
                            Experience: {job.experienceRequired ?? "1.5+ years"}
                          </span>
                          <span>
                            Posted:{" "}
                            {new Date(job.postedAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        </div>

                        {job.skills.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {job.skills.slice(0, 8).map((skill) => (
                              <Badge
                                key={skill}
                                variant="outline"
                                className="text-[10px]"
                              >
                                {skill}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                        {job.sourceUrl ? (
                          <Button variant="outline" size="sm" asChild>
                            <a
                              href={job.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Job URL
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          variant={job.isSaved ? "secondary" : "outline"}
                          size="sm"
                          onClick={() => void toggleSave(job)}
                        >
                          <Bookmark
                            className={cn(
                              "h-3.5 w-3.5",
                              job.isSaved && "fill-current text-primary"
                            )}
                          />
                          {job.isSaved ? "Saved" : "Save Job"}
                        </Button>

                        {alreadyApplied ? (
                          <Button variant="secondary" size="sm" asChild>
                            <Link href="/applications">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                              Applied
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={applyingJobId === job.id}
                            onClick={() => void handleApplyNow(job)}
                          >
                            {applyingJobId === job.id ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Applying...
                              </>
                            ) : (
                              <>
                                <Send className="h-3.5 w-3.5" />
                                Apply Now
                              </>
                            )}
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${job.title}`}
                          onClick={() => void handleDelete(job.id)}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
