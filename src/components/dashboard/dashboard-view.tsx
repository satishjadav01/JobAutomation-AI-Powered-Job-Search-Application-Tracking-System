"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Bot,
  Calendar,
  Clock,
  Database,
  LogIn,
  Mail,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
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
import { AiRecommendationsPanel } from "@/components/dashboard/ai-recommendations-panel";
import { ApplicationStatusChart } from "@/components/dashboard/application-status-chart";
import { AutomationTimeline } from "@/components/dashboard/automation-timeline";
import { DailyActivityChart } from "@/components/dashboard/daily-activity-chart";
import { DashboardStats } from "@/components/dashboard/dashboard-stats";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentApplicationsTable } from "@/components/dashboard/recent-applications-table";
import { RecentJobsTable } from "@/components/dashboard/recent-jobs-table";
import { WeeklySearchChart } from "@/components/dashboard/weekly-search-chart";
import {
  AUTOMATION_TIMELINE,
  DAILY_ACTIVITY_BY_RANGE,
  DATE_RANGE_OPTIONS,
  METRICS_BY_RANGE,
  RECENT_APPLICATIONS,
  RECENT_JOB_OPENINGS,
  WEEKLY_SEARCH_BY_RANGE,
} from "@/data/dashboard-sample";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  ApplicationStatus,
  AutomationEvent,
  DailyActivityPoint,
  DashboardMetrics,
  DateRangeKey,
  JobOpening,
  RecentApplication,
  TimelineCategory,
  WeeklySearchPoint,
  WorkMode,
} from "@/types/dashboard";

interface BackendDashboardResponse {
  range: DateRangeKey;
  metrics: DashboardMetrics;
  dailyActivity: DailyActivityPoint[];
  weeklySearch: WeeklySearchPoint[];
  jobs: {
    id: string;
    title: string;
    location: string;
    workMode: "REMOTE" | "HYBRID" | "ONSITE";
    salaryDisplay?: string | null;
    source: string;
    status: "NEW" | "SHORTLISTED" | "APPLIED" | "ARCHIVED";
    postedAt: string;
    company: { name: string };
    jobMatches: { matchScore: number }[];
  }[];
  applications: {
    id: string;
    status:
      | "SAVED"
      | "READY_TO_APPLY"
      | "PENDING_APPROVAL"
      | "APPLIED"
      | "UNDER_REVIEW"
      | "INTERVIEW"
      | "REJECTED"
      | "SELECTED"
      | "FAILED";
    employerResponse?: string | null;
    appliedAt: string;
    job: { title: string; company: { name: string } };
    resume?: { fileName: string } | null;
  }[];
  logs: {
    id: string;
    category: "DISCOVERY" | "APPLICATION" | "RESPONSE" | "RESUME" | "SYSTEM";
    title: string;
    description: string;
    status: "COMPLETED" | "ACTIVE" | "ATTENTION";
    createdAt: string;
  }[];
  emailStats?: {
    totalResponses: number;
    interviewInvitations: number;
    rejections: number;
    applicationConfirmations: number;
    pendingResponses: number;
    unreadCount: number;
  };
  recentEmails?: {
    id: string;
    sender: string;
    subject: string;
    category: string;
    receivedAt: string;
    isRead: boolean;
  }[];
  automation?: {
    lastDiscoveryAt: string | null;
    nextDiscoveryAt: string | null;
    discoveryFrequency: string;
    discoveryCron: string;
    timezone: string;
    autoDiscoverJobs: boolean;
    autoTailorResume: boolean;
    minMatchScore: number;
    dailyApplicationLimit: number;
    jobsFoundToday: number;
    newMatchingJobs: number;
    applicationsSubmittedToday: number;
    recruiterEmailsSentToday: number;
    failedTasks: number;
    workerStatus: "running" | "idle" | "unavailable";
    schedulerAvailable: boolean;
    schedulerReason: string | null;
    queueName: string;
    activeSchedulersCount: number;
  };
}

function daysSince(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

function mapWorkMode(mode: "REMOTE" | "HYBRID" | "ONSITE"): WorkMode {
  if (mode === "HYBRID") return "Hybrid";
  if (mode === "ONSITE") return "Onsite";
  return "Remote";
}

function mapAppStatus(
  status:
    | "SAVED"
    | "READY_TO_APPLY"
    | "PENDING_APPROVAL"
    | "APPLIED"
    | "UNDER_REVIEW"
    | "INTERVIEW"
    | "REJECTED"
    | "SELECTED"
    | "FAILED"
): ApplicationStatus {
  if (status === "SELECTED") return "Successful";
  if (status === "INTERVIEW") return "Interview";
  if (status === "REJECTED" || status === "FAILED") return "Rejected";
  return "Pending";
}

function mapLogCategory(
  category: "DISCOVERY" | "APPLICATION" | "RESPONSE" | "RESUME" | "SYSTEM"
): TimelineCategory {
  if (category === "DISCOVERY") return "Discovery";
  if (category === "RESPONSE") return "Response";
  if (category === "RESUME") return "Resume";
  return "Application";
}

export function DashboardView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  const { user, isLoading: authLoading } = useAuth();

  const [dateRange, setDateRange] = React.useState<DateRangeKey>("30d");
  const [searchQuery, setSearchQuery] = React.useState(urlQuery);
  const [statusFilter, setStatusFilter] = React.useState<
    ApplicationStatus | "All"
  >("All");
  const [workModeFilter, setWorkModeFilter] = React.useState<WorkMode | "All">(
    "All"
  );
  const [timelineCategory, setTimelineCategory] = React.useState<
    TimelineCategory | "All"
  >("All");
  const [liveData, setLiveData] =
    React.useState<BackendDashboardResponse | null>(null);

  React.useEffect(() => {
    setSearchQuery(urlQuery);
  }, [urlQuery]);

  React.useEffect(() => {
    if (!user) {
      setLiveData(null);
      return;
    }

    let cancelled = false;
    apiRequest<BackendDashboardResponse>(
      `/dashboard/summary?range=${dateRange}`
    )
      .then((res) => {
        if (!cancelled) setLiveData(res);
      })
      .catch(() => {
        if (!cancelled) setLiveData(null);
      });

    return () => {
      cancelled = true;
    };
  }, [user, dateRange]);

  const activeRangeOption =
    DATE_RANGE_OPTIONS.find((item) => item.key === dateRange) ??
    DATE_RANGE_OPTIONS[1];

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const sourceJobs: JobOpening[] = React.useMemo(() => {
    if (!liveData) return RECENT_JOB_OPENINGS;
    return liveData.jobs.map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company.name,
      location: job.location,
      workMode: mapWorkMode(job.workMode),
      salary: job.salaryDisplay ?? "Not listed",
      matchScore: job.jobMatches[0]?.matchScore ?? 85,
      source: job.source,
      status:
        job.status === "APPLIED"
          ? "Applied"
          : job.status === "SHORTLISTED"
            ? "Shortlisted"
            : "New",
      postedAt: new Date(job.postedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      daysAgo: daysSince(job.postedAt),
    }));
  }, [liveData]);

  const sourceApplications: RecentApplication[] = React.useMemo(() => {
    if (!liveData) return RECENT_APPLICATIONS;
    return liveData.applications.map((app) => ({
      id: app.id,
      role: app.job.title,
      company: app.job.company.name,
      resumeVersion: app.resume?.fileName ?? "Default_Resume.pdf",
      status: mapAppStatus(app.status),
      employerResponse: app.employerResponse ?? "Awaiting update",
      appliedAt: new Date(app.appliedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
      }),
      daysAgo: daysSince(app.appliedAt),
    }));
  }, [liveData]);

  const sourceTimeline: AutomationEvent[] = React.useMemo(() => {
    if (!liveData) return AUTOMATION_TIMELINE;
    return liveData.logs.map((evt) => ({
      id: evt.id,
      title: evt.title,
      description: evt.description,
      category: mapLogCategory(evt.category),
      status:
        evt.status === "ATTENTION"
          ? "attention"
          : evt.status === "ACTIVE"
            ? "active"
            : "completed",
      timestamp: new Date(evt.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      daysAgo: daysSince(evt.createdAt),
    }));
  }, [liveData]);

  const filteredJobs = React.useMemo(() => {
    return sourceJobs.filter((job) => {
      if (!liveData && job.daysAgo > activeRangeOption.maxDays) return false;
      if (workModeFilter !== "All" && job.workMode !== workModeFilter) {
        return false;
      }
      if (normalizedQuery) {
        const haystack =
          `${job.title} ${job.company} ${job.location} ${job.source}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [sourceJobs, liveData, activeRangeOption.maxDays, workModeFilter, normalizedQuery]);

  const filteredApplications = React.useMemo(() => {
    return sourceApplications.filter((app) => {
      if (!liveData && app.daysAgo > activeRangeOption.maxDays) return false;
      if (statusFilter !== "All" && app.status !== statusFilter) {
        return false;
      }
      if (normalizedQuery) {
        const haystack =
          `${app.role} ${app.company} ${app.resumeVersion} ${app.employerResponse}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [
    sourceApplications,
    liveData,
    activeRangeOption.maxDays,
    statusFilter,
    normalizedQuery,
  ]);

  const filteredTimeline = React.useMemo(() => {
    return sourceTimeline.filter((evt) => {
      if (!liveData && evt.daysAgo > activeRangeOption.maxDays) return false;
      if (timelineCategory !== "All" && evt.category !== timelineCategory) {
        return false;
      }
      if (normalizedQuery) {
        const haystack =
          `${evt.title} ${evt.description} ${evt.category}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [
    sourceTimeline,
    liveData,
    activeRangeOption.maxDays,
    timelineCategory,
    normalizedQuery,
  ]);

  const hasActiveFilters =
    normalizedQuery.length > 0 ||
    statusFilter !== "All" ||
    workModeFilter !== "All" ||
    timelineCategory !== "All" ||
    dateRange !== "30d";

  const handleResetFilters = () => {
    setDateRange("30d");
    setSearchQuery("");
    setStatusFilter("All");
    setWorkModeFilter("All");
    setTimelineCategory("All");
    if (urlQuery) {
      router.replace("/dashboard");
    }
  };

  const handleExportCsv = () => {
    const header = "Role,Company,Resume,Status,Employer Response,Applied\n";
    const rows = filteredApplications
      .map(
        (app) =>
          `"${app.role}","${app.company}","${app.resumeVersion}","${app.status}","${app.employerResponse}","${app.appliedAt}"`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `jobpilot-applications-${dateRange}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const metrics = liveData ? liveData.metrics : METRICS_BY_RANGE[dateRange];
  const dailyActivity =
    liveData && liveData.dailyActivity.length > 0
      ? liveData.dailyActivity
      : DAILY_ACTIVITY_BY_RANGE[dateRange];
  const weeklySearch =
    liveData && liveData.weeklySearch.length > 0
      ? liveData.weeklySearch
      : WEEKLY_SEARCH_BY_RANGE[dateRange];

  return (
    <div className="space-y-6">
      {!authLoading && !user ? (
        <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 text-xs">
            <Database className="h-4 w-4 shrink-0 text-primary" />
            <span className="text-foreground">
              Viewing UI demo metrics. Sign in to load and persist your live
              PostgreSQL workspace data.
            </span>
          </div>
          <Button size="sm" variant="default" asChild>
            <Link href="/login">
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </Link>
          </Button>
        </div>
      ) : null}

      {/* Personalized Welcome Banner + Date Range & Search Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card/70 p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              {user
                ? `Welcome back, ${user.fullName.split(" ")[0]}`
                : "JobPilot AI Overview"}
            </h1>
            {user ? (
              <Badge variant="success" className="gap-1.5">
                <Database className="h-3 w-3" />
                PostgreSQL Live
              </Badge>
            ) : (
              <Badge variant="outline">Demo Preview</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {user?.profile?.targetRole
              ? `Targeting ${user.profile.targetRole} · Monitor job discovery, AI matches, and application velocity.`
              : "Monitor job discovery, outbound applications, employer responses, and pipeline velocity."}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button asChild size="sm" className="h-8 gap-1.5 text-xs">
              <Link href="/agent">
                <Bot className="h-3.5 w-3.5" />
                Ask AI Agent
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
              <Link href="/jobs">
                <Sparkles className="h-3.5 w-3.5" />
                Discover Jobs
              </Link>
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter roles, companies, events..."
              aria-label="Filter dashboard records"
              className="h-9 pl-8 pr-8 text-xs"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  if (urlQuery) router.replace("/dashboard");
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Date range filter"
            className="inline-flex items-center rounded-lg border bg-muted/40 p-1"
          >
            <Calendar className="mx-2 h-3.5 w-3.5 text-muted-foreground" />
            {DATE_RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setDateRange(option.key)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  dateRange === option.key
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {option.shortLabel}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active Filter Summary */}
      {hasActiveFilters ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Active filters:</span>
          <Badge variant="outline">{activeRangeOption.label}</Badge>
          {statusFilter !== "All" ? (
            <Badge variant="secondary">Status: {statusFilter}</Badge>
          ) : null}
          {workModeFilter !== "All" ? (
            <Badge variant="secondary">Work mode: {workModeFilter}</Badge>
          ) : null}
          {timelineCategory !== "All" ? (
            <Badge variant="secondary">Timeline: {timelineCategory}</Badge>
          ) : null}
          {normalizedQuery ? (
            <Badge variant="secondary">Search: &ldquo;{searchQuery}&rdquo;</Badge>
          ) : null}
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={handleResetFilters}
            className="h-auto px-1 py-0 text-xs"
          >
            Clear all
          </Button>
        </div>
      ) : null}

      {/* 7 Core KPI Stat Cards */}
      <DashboardStats
        metrics={metrics}
        activeStatusFilter={statusFilter}
        onSelectStatus={setStatusFilter}
      />

      {/* Quick Action Bar */}
      <QuickActions
        onExportCsv={handleExportCsv}
        onFilterInterviews={() =>
          setStatusFilter((prev) => (prev === "Interview" ? "All" : "Interview"))
        }
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
      />

      {/* AI Recommendations & Match Score Visualization */}
      <AiRecommendationsPanel />

      {/* Hourly Automatic Job Discovery & Worker Telemetry */}
      {liveData?.automation ? (
        <Card>
          <CardHeader className="flex flex-col gap-2 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  Hourly Automatic Job Discovery
                </CardTitle>
                <Badge variant="outline">
                  {liveData.automation.discoveryFrequency} ({liveData.automation.discoveryCron})
                </Badge>
                <Badge variant="outline">{liveData.automation.timezone}</Badge>
              </div>
              <CardDescription>
                {liveData.automation.schedulerAvailable
                  ? `BullMQ queue "${liveData.automation.queueName}" (${liveData.automation.activeSchedulersCount} active hourly schedule${liveData.automation.activeSchedulersCount === 1 ? "" : "s"}).`
                  : liveData.automation.schedulerReason ??
                    "Redis unavailable — configure REDIS_URL to run hourly background workers 24/7."}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant={
                  liveData.automation.workerStatus === "running"
                    ? "success"
                    : liveData.automation.workerStatus === "idle"
                      ? "secondary"
                      : "warning"
                }
              >
                <Activity className="mr-1 h-3 w-3" />
                Worker:{" "}
                {liveData.automation.workerStatus === "running"
                  ? "Running"
                  : liveData.automation.workerStatus === "idle"
                    ? "Idle"
                    : "Unavailable"}
              </Badge>
              <Button variant="outline" size="sm" asChild>
                <Link href="/jobs">Manage Discovery</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  Last Discovery
                </p>
                <p className="mt-1 text-xs font-semibold text-foreground">
                  {liveData.automation.lastDiscoveryAt
                    ? new Date(
                        liveData.automation.lastDiscoveryAt
                      ).toLocaleString("en-IN", {
                        timeZone: liveData.automation.timezone,
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Not run yet"}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  Next Discovery
                </p>
                <p className="mt-1 text-xs font-semibold text-foreground">
                  {liveData.automation.nextDiscoveryAt
                    ? new Date(
                        liveData.automation.nextDiscoveryAt
                      ).toLocaleString("en-IN", {
                        timeZone: liveData.automation.timezone,
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Pending"}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">Frequency</p>
                <p className="mt-1 text-xs font-semibold text-foreground">
                  {liveData.automation.discoveryFrequency}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Jobs Found Today
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground">
                  {liveData.automation.jobsFoundToday}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Sparkles className="h-3 w-3" />
                  New Matching Jobs
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground">
                  {liveData.automation.newMatchingJobs}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Applied Today
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground">
                  {liveData.automation.applicationsSubmittedToday}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Send className="h-3 w-3" />
                  Recruiter Emails Today
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground">
                  {liveData.automation.recruiterEmailsSentToday}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <AlertTriangle className="h-3 w-3" />
                  Failed Tasks
                </p>
                <p
                  className={cn(
                    "mt-1 text-lg font-semibold",
                    liveData.automation.failedTasks > 0
                      ? "text-destructive"
                      : "text-foreground"
                  )}
                >
                  {liveData.automation.failedTasks}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Primary Time-Series Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <DailyActivityChart
          data={dailyActivity}
          rangeLabel={activeRangeOption.label}
        />
        <WeeklySearchChart
          data={weeklySearch}
          rangeLabel={activeRangeOption.label}
        />
      </div>

      {/* Status Distribution + Automation Activity Timeline */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 xl:col-span-4">
          <ApplicationStatusChart
            metrics={metrics}
            activeStatusFilter={statusFilter}
            onSelectStatus={setStatusFilter}
          />
        </div>
        <div className="lg:col-span-7 xl:col-span-8">
          <AutomationTimeline
            events={filteredTimeline}
            categoryFilter={timelineCategory}
            onCategoryChange={setTimelineCategory}
          />
        </div>
      </div>

      {/* Tables */}
      <RecentJobsTable
        jobs={filteredJobs}
        workModeFilter={workModeFilter}
        onWorkModeChange={setWorkModeFilter}
        onResetFilters={handleResetFilters}
      />

      <RecentApplicationsTable
        applications={filteredApplications}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        onResetFilters={handleResetFilters}
      />

      {liveData?.emailStats ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base">
                  Employer Email Responses
                </CardTitle>
                {liveData.emailStats.unreadCount > 0 ? (
                  <Badge variant="default">
                    {liveData.emailStats.unreadCount} unread
                  </Badge>
                ) : null}
              </div>
              <CardDescription>
                Categorized responses detected from your connected inbox.
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/emails">
                <Mail className="h-3.5 w-3.5" />
                Open Emails
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                {
                  label: "Total Responses",
                  val: liveData.emailStats.totalResponses,
                },
                {
                  label: "Interview Invitations",
                  val: liveData.emailStats.interviewInvitations,
                },
                { label: "Rejections", val: liveData.emailStats.rejections },
                {
                  label: "Confirmations",
                  val: liveData.emailStats.applicationConfirmations,
                },
                {
                  label: "Pending Responses",
                  val: liveData.emailStats.pendingResponses,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border bg-muted/20 p-3"
                >
                  <p className="text-[11px] text-muted-foreground">
                    {stat.label}
                  </p>
                  <p className="mt-1 text-lg font-semibold text-foreground">
                    {stat.val}
                  </p>
                </div>
              ))}
            </div>

            {liveData.recentEmails && liveData.recentEmails.length > 0 ? (
              <div className="divide-y divide-border rounded-lg border">
                {liveData.recentEmails.map((em) => (
                  <Link
                    key={em.id}
                    href="/emails"
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-accent/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {em.subject}
                      </p>
                      <p className="truncate text-muted-foreground">
                        {em.sender}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {em.category.replace(/_/g, " ")}
                    </Badge>
                  </Link>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
