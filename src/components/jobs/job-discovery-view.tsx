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
  country?: string | null;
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
  matchLabel?: "Excellent Match" | "Good Match" | "Average Match" | "Low Match" | null;
  company: { name: string };
  jobMatches: { matchScore: number; matchedSkills: string[] }[];
  applications?: { id: string; status: string }[];
}

interface SourceStatus {
  sourceId: string;
  sourceName: string;
  category: string;
  status: "available" | "unavailable";
  health?:
    | "ACTIVE"
    | "CONFIGURATION_MISSING"
    | "RATE_LIMITED"
    | "API_ERROR"
    | "NO_RESULTS"
    | "DISABLED";
  fetchedCount: number;
  relevantCount: number;
  rejectedCount?: number;
  apiErrors?: number;
  rateLimitErrors?: number;
  lastAttemptedSync?: string | null;
  lastSuccessfulSync?: string | null;
  nextScheduledSync?: string | null;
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

interface JobSyncLogItem {
  id: string;
  trigger: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  startedAt: string;
  completedAt: string | null;
  jobsFetched: number;
  newJobsInserted: number;
  duplicatesSkipped: number;
  errors: string | null;
}

interface JobSyncStatusPayload {
  autoSyncEnabled: boolean;
  timezone: string;
  cron: string;
  frequencyLabel: string;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  scheduler: SchedulerStatus;
  latestSyncLog: JobSyncLogItem | null;
  stats: {
    totalJobsFound: number;
    newJobsToday: number;
    matchedJobs: number;
    appliedJobs: number;
    applicationsPending?: number;
    needsAttention?: number;
    interviews?: number;
    shortlistedJobs: number;
    rejectedApplications: number;
  };
}

const SKILL_FILTERS = [
  "All",
  "React",
  "Next.js",
  "Node.js",
  "TypeScript",
  "JavaScript",
  "MongoDB",
  "PostgreSQL",
  "SQL",
  "Express",
  "HTML",
  "CSS",
  "Git",
];

const LOCATION_FILTERS = [
  { label: "All Locations", value: "" },
  { label: "Surat, Gujarat", value: "Surat" },
  { label: "Ahmedabad, Gujarat", value: "Ahmedabad" },
  { label: "All India", value: "India" },
  { label: "Remote India", value: "Remote India" },
  { label: "Bengaluru", value: "Bengaluru" },
  { label: "Pune", value: "Pune" },
  { label: "Hyderabad", value: "Hyderabad" },
  { label: "Mumbai", value: "Mumbai" },
];

const ROLE_FILTERS = [
  { label: "All Roles", value: "" },
  { label: "React.js Developer", value: "React" },
  { label: "Next.js Developer", value: "Next.js" },
  { label: "Node.js Developer", value: "Node.js" },
  { label: "MERN Stack Developer", value: "MERN" },
  { label: "Full Stack Developer", value: "Full Stack" },
  { label: "Frontend Developer", value: "Frontend" },
  { label: "Junior Software Engineer", value: "Junior Software" },
];

export function JobDiscoveryView() {
  const { user, isLoading: authLoading } = useAuth();

  const [jobs, setJobs] = React.useState<JobRecord[]>([]);
  const [resumes, setResumes] = React.useState<ResumeOption[]>([]);
  const [discoveryStatus, setDiscoveryStatus] =
    React.useState<DiscoveryStatusPayload | null>(null);
  const [jobSyncStatus, setJobSyncStatus] =
    React.useState<JobSyncStatusPayload | null>(null);
  const [syncHistory, setSyncHistory] = React.useState<JobSyncLogItem[]>([]);
  const [last24HoursCount, setLast24HoursCount] = React.useState(0);

  const [loading, setLoading] = React.useState(false);
  const [discovering, setDiscovering] = React.useState(false);
  const [applyingJobId, setApplyingJobId] = React.useState<string | null>(null);
  const [showSources, setShowSources] = React.useState(true);
  const [showHistory, setShowHistory] = React.useState(false);
  const [showCreate, setShowCreate] = React.useState(false);

  const [bannerMessage, setBannerMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("");
  const [selectedSkill, setSelectedSkill] = React.useState("All");
  const [locationFilter, setLocationFilter] = React.useState("");
  const [workModeFilter, setWorkModeFilter] = React.useState("");
  const [maxExperience, setMaxExperience] = React.useState("");
  const [minMatchFilter, setMinMatchFilter] = React.useState("");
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
      if (roleFilter) params.set("role", roleFilter);
      if (selectedSkill !== "All") params.set("skills", selectedSkill);
      if (locationFilter) params.set("location", locationFilter);
      if (workModeFilter) params.set("workMode", workModeFilter);
      if (maxExperience) params.set("maxExperience", maxExperience);
      if (minMatchFilter) params.set("minMatch", minMatchFilter);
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
    roleFilter,
    selectedSkill,
    locationFilter,
    workModeFilter,
    maxExperience,
    minMatchFilter,
    last24hOnly,
    savedOnly,
  ]);

  const loadMeta = React.useCallback(async () => {
    if (!user) return;
    try {
      const [statusData, resumeList, syncStatusData, historyData] =
        await Promise.all([
          apiRequest<DiscoveryStatusPayload>("/jobs/discovery/status"),
          apiRequest<ResumeOption[]>("/profile/resumes"),
          apiRequest<JobSyncStatusPayload>("/job-sync/status"),
          apiRequest<{ items: JobSyncLogItem[]; total: number }>(
            "/job-sync/history?limit=10"
          ),
        ]);
      setDiscoveryStatus(statusData);
      setResumes(resumeList);
      setJobSyncStatus(syncStatusData);
      setSyncHistory(historyData.items);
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
      const res = await apiRequest<DiscoveryRunResponse>("/job-sync/start", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setBannerMessage(
        `Job sync complete: ${res.newJobsInserted} new jobs stored, ${res.duplicatesSkipped} duplicates skipped (${res.last24HoursCount} posted in last 24h).`
      );
      await Promise.all([loadJobs(), loadMeta()]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Job synchronization failed."
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handleScheduleToggle = async () => {
    if (!user) return;
    setError(null);
    const nextEnabled = !(
      jobSyncStatus?.autoSyncEnabled ??
      discoveryStatus?.autoDiscoverJobs ??
      false
    );
    try {
      await apiRequest("/job-sync/toggle", {
        method: "POST",
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      setBannerMessage(
        nextEnabled
          ? "Automatic 30-minute job sync enabled (*/30 * * * *)."
          : "Automatic 30-minute job sync paused."
      );
      await loadMeta();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to update automatic 30-minute sync schedule."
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
                    Syncing...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    Manual Sync Now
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
          {/* Dashboard Statistics */}
          {jobSyncStatus?.stats ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: "Total Jobs Found",
                  value: jobSyncStatus.stats.totalJobsFound,
                },
                {
                  label: "New Jobs Today",
                  value: jobSyncStatus.stats.newJobsToday,
                },
                {
                  label: "Matched Jobs",
                  value: jobSyncStatus.stats.matchedJobs,
                },
                {
                  label: "Applications Submitted",
                  value: jobSyncStatus.stats.appliedJobs,
                },
                {
                  label: "Applications Pending",
                  value: jobSyncStatus.stats.applicationsPending ?? 0,
                },
                {
                  label: "Needs Attention",
                  value: jobSyncStatus.stats.needsAttention ?? 0,
                },
                {
                  label: "Interviews",
                  value: jobSyncStatus.stats.interviews ?? 0,
                },
                {
                  label: "Rejections",
                  value: jobSyncStatus.stats.rejectedApplications,
                },
              ].map((stat) => (
                <Card key={stat.label}>
                  <CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">
                      {stat.label}
                    </p>
                    <p className="mt-1 text-2xl font-bold text-foreground">
                      {stat.value}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : null}

          {/* Preferences & Sources / BullMQ Scheduler Status */}
          <Card>
            <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">
                    Automatic 2-Min Job Sync &amp; Source Monitoring
                  </CardTitle>
                  <Badge variant="outline">1.5+ yrs exp</Badge>
                  <Badge variant="outline">
                    Gujarat (All Modes) · India &amp; Global (Remote)
                  </Badge>
                </div>
                <CardDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Last Sync:{" "}
                    {jobSyncStatus?.lastSyncAt
                      ? new Date(jobSyncStatus.lastSyncAt).toLocaleString(
                          "en-IN",
                          {
                            timeZone: jobSyncStatus.timezone ?? "Asia/Kolkata",
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          }
                        )
                      : "Not synced yet"}
                  </span>
                  <span>
                    Next Sync:{" "}
                    {jobSyncStatus?.nextSyncAt
                      ? new Date(jobSyncStatus.nextSyncAt).toLocaleString(
                          "en-IN",
                          {
                            timeZone: jobSyncStatus.timezone ?? "Asia/Kolkata",
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          }
                        )
                      : jobSyncStatus?.autoSyncEnabled
                      ? "Scheduled every 30 min"
                      : "Paused"}
                  </span>
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={
                    (jobSyncStatus?.autoSyncEnabled ??
                      discoveryStatus?.autoDiscoverJobs)
                      ? "default"
                      : "outline"
                  }
                  onClick={() => void handleScheduleToggle()}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {(jobSyncStatus?.autoSyncEnabled ??
                    discoveryStatus?.autoDiscoverJobs)
                    ? "Auto Sync: ON"
                    : "Auto Sync: OFF"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowHistory((v) => !v)}
                >
                  {showHistory ? "Hide Sync History" : "Sync History"}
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

            {showHistory ? (
              <CardContent className="border-t pt-4">
                <p className="mb-2 text-xs font-semibold text-foreground">
                  Recent Sync History (JobSyncLog)
                </p>
                {syncHistory.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No sync runs recorded yet. Click Manual Sync Now to run the
                    first sync.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {syncHistory.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              item.status === "COMPLETED"
                                ? "success"
                                : item.status === "FAILED"
                                ? "destructive"
                                : "secondary"
                            }
                            className="text-[10px]"
                          >
                            {item.status}
                          </Badge>
                          <span className="font-medium text-foreground">
                            {item.trigger}
                          </span>
                          <span className="text-muted-foreground">
                            {new Date(item.startedAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                          <span>Fetched: {item.jobsFetched}</span>
                          <span>New: {item.newJobsInserted}</span>
                          <span>Duplicates: {item.duplicatesSkipped}</span>
                          {item.errors ? (
                            <span className="text-destructive">
                              {item.errors}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            ) : null}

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

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {discoveryStatus.sources.map((src) => {
                    const health =
                      src.health ??
                      (src.status === "available" ? "ACTIVE" : "API_ERROR");
                    const rejected =
                      src.rejectedCount ??
                      Math.max(0, src.fetchedCount - src.relevantCount);
                    return (
                      <div
                        key={src.sourceId}
                        className="space-y-2 rounded-lg border bg-background/60 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-foreground">
                            {src.sourceName}
                          </span>
                          <Badge
                            variant={
                              health === "ACTIVE"
                                ? "success"
                                : health === "CONFIGURATION_MISSING" ||
                                    health === "NO_RESULTS"
                                  ? "warning"
                                  : "destructive"
                            }
                            className="shrink-0 text-[10px]"
                          >
                            {health}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 rounded border bg-muted/20 p-2 text-[10px]">
                          <div>
                            <p className="text-muted-foreground">Fetched</p>
                            <p className="font-semibold text-foreground">
                              {src.fetchedCount}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Accepted</p>
                            <p className="font-semibold text-emerald-500">
                              {src.relevantCount}
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Rejected</p>
                            <p className="font-semibold text-foreground">
                              {rejected}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-0.5 text-[10px] text-muted-foreground">
                          <p>
                            API Errors: {src.apiErrors ?? 0} · Rate-Limit:{" "}
                            {src.rateLimitErrors ?? 0}
                          </p>
                          <p>
                            Last Success:{" "}
                            {src.lastSuccessfulSync
                              ? new Date(
                                  src.lastSuccessfulSync
                                ).toLocaleTimeString("en-IN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Never"}
                            {" · "}Attempted:{" "}
                            {src.lastAttemptedSync
                              ? new Date(
                                  src.lastAttemptedSync
                                ).toLocaleTimeString("en-IN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Just now"}
                          </p>
                          {src.reason ? (
                            <p className="line-clamp-2 text-amber-500">
                              {src.reason}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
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
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-7">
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
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  {ROLE_FILTERS.map((role) => (
                    <option key={role.label} value={role.value}>
                      {role.label}
                    </option>
                  ))}
                </select>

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
                  aria-label="Filter by work mode"
                  value={workModeFilter}
                  onChange={(e) => setWorkModeFilter(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">All Work Modes</option>
                  <option value="REMOTE">Remote</option>
                  <option value="HYBRID">Hybrid</option>
                  <option value="ONSITE">Onsite</option>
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
                  aria-label="Filter by minimum match percentage"
                  value={minMatchFilter}
                  onChange={(e) => setMinMatchFilter(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">All Match %</option>
                  <option value="90">90–100% (Excellent)</option>
                  <option value="75">75%+ (Good & Above)</option>
                  <option value="50">50%+ (Average & Above)</option>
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
                          <Badge
                            variant={
                              match >= 90
                                ? "success"
                                : match >= 75
                                ? "default"
                                : match >= 50
                                ? "secondary"
                                : "outline"
                            }
                          >
                            {match}%{job.matchLabel ? ` · ${job.matchLabel}` : " match"}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {job.company.name}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {job.location} ({job.workMode})
                            {job.country ? ` · ${job.country}` : ""}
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
