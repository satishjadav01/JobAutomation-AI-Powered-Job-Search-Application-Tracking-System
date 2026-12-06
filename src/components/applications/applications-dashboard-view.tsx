"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  LogIn,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  ALL_APPLICATION_STATUSES,
  APPLICATION_STATUS_META,
  ApplicationStatusBadge,
  type BackendApplicationStatus,
} from "@/components/applications/application-status-badge";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface ApplicationRecord {
  id: string;
  jobId: string;
  companyName?: string | null;
  jobTitle?: string | null;
  jobUrl?: string | null;
  status: BackendApplicationStatus;
  employerResponse?: string | null;
  submissionChannel?: string | null;
  submissionConfirmed: boolean;
  submissionConfirmedAt?: string | null;
  approvedByUser: boolean;
  failureReason?: string | null;
  appliedAt: string;
  updatedAt: string;
  job: {
    id: string;
    title: string;
    sourceUrl?: string | null;
    company: { name: string };
  };
  resume?: { id: string; title: string; fileName: string } | null;
}

interface MatchingJobItem {
  id: string;
  title: string;
  location: string;
  workMode: string;
  salaryDisplay?: string | null;
  sourceUrl?: string | null;
  matchScore: number;
  company: { name: string };
  existingApplication: {
    id: string;
    status: BackendApplicationStatus;
  } | null;
}

interface DailyReportPayload {
  date: string;
  summary: {
    totalTouched: number;
    confirmedApplied: number;
    pendingApproval: number;
    readyToApply: number;
    failed: number;
    interviews: number;
    activityLogsCount: number;
  };
  logs: {
    id: string;
    title: string;
    description: string;
    createdAt: string;
  }[];
}

export function ApplicationsDashboardView() {
  const { user, isLoading: authLoading } = useAuth();

  const [applications, setApplications] = React.useState<ApplicationRecord[]>(
    []
  );
  const [statusCounts, setStatusCounts] = React.useState<Record<string, number>>(
    {}
  );
  const [matchingJobs, setMatchingJobs] = React.useState<MatchingJobItem[]>([]);
  const [dailyReport, setDailyReport] =
    React.useState<DailyReportPayload | null>(null);

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    BackendApplicationStatus | "ALL"
  >("ALL");
  const [reportDate, setReportDate] = React.useState(() =>
    new Date().toLocaleDateString("en-CA")
  );
  const [showMatchingJobs, setShowMatchingJobs] = React.useState(true);

  const [loading, setLoading] = React.useState(false);
  const [preparingJobId, setPreparingJobId] = React.useState<string | null>(
    null
  );
  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const [appsRes, matchingRes, reportRes] = await Promise.all([
        apiRequest<{
          items: ApplicationRecord[];
          statusCounts: Record<string, number>;
        }>(`/applications?${params.toString()}`),
        apiRequest<MatchingJobItem[]>("/applications/matching-jobs"),
        apiRequest<DailyReportPayload>(
          `/applications/report/daily?date=${reportDate}`
        ),
      ]);

      setApplications(appsRes.items);
      setStatusCounts(appsRes.statusCounts);
      setMatchingJobs(matchingRes);
      setDailyReport(reportRes);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load applications."
      );
    } finally {
      setLoading(false);
    }
  }, [user, search, statusFilter, reportDate]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handlePrepare = async (job: MatchingJobItem) => {
    setPreparingJobId(job.id);
    setError(null);
    setBanner(null);
    try {
      const created = await apiRequest<ApplicationRecord>(
        "/applications/prepare",
        {
          method: "POST",
          body: JSON.stringify({
            jobId: job.id,
            requestedStatus: "PENDING_APPROVAL",
          }),
        }
      );
      setBanner(
        `Prepared application for ${job.title} at ${job.company.name} with customized cover letter & Q&A (status: ${APPLICATION_STATUS_META[created.status].label}).`
      );
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to prepare application."
      );
    } finally {
      setPreparingJobId(null);
    }
  };

  const handleApprove = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/applications/${id}/approve`, { method: "POST" });
      setBanner("Manual approval granted. Status updated to Ready to Apply.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to approve application."
      );
    }
  };

  const handleConfirmSubmitted = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/applications/${id}/submit`, {
        method: "POST",
        body: JSON.stringify({
          channel: "MANUAL_CONFIRMATION",
          confirmManualApproval: true,
          confirmed: true,
        }),
      });
      setBanner("Submission confirmed and status updated to Applied.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to confirm submission."
      );
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/applications/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete application."
      );
    }
  };

  const totalCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application Automation & Tracking"
        description="Prepare customized cover letters & form answers, enforce manual approval, detect duplicates, and track confirmed submissions."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowMatchingJobs((v) => !v)}
            >
              <Sparkles className="h-4 w-4" />
              {showMatchingJobs ? "Hide Matching Jobs" : "Show Matching Jobs"}
            </Button>
          )
        }
      />

      {banner ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {banner}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline"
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
          icon={Send}
          title="Sign in to automate & track applications"
          description="Prepare applications from matching jobs, approve before submission, prevent duplicates, and view daily reports."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* KPI Summary */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Total Applications"
              value={String(totalCount)}
              helper="Stored in PostgreSQL"
              icon={Send}
            />
            <StatCard
              title="Pending Approval"
              value={String(statusCounts.PENDING_APPROVAL ?? 0)}
              helper={`${statusCounts.READY_TO_APPLY ?? 0} ready to apply`}
              icon={Clock}
            />
            <StatCard
              title="Confirmed Applied"
              value={String(
                (statusCounts.APPLIED ?? 0) +
                  (statusCounts.UNDER_REVIEW ?? 0) +
                  (statusCounts.INTERVIEW ?? 0) +
                  (statusCounts.SELECTED ?? 0)
              )}
              helper="Only confirmed submissions"
              icon={CheckCircle2}
            />
            <StatCard
              title="Interviews & Selected"
              value={String(
                (statusCounts.INTERVIEW ?? 0) + (statusCounts.SELECTED ?? 0)
              )}
              helper={`${statusCounts.FAILED ?? 0} failed · ${statusCounts.REJECTED ?? 0} rejected`}
              icon={Sparkles}
            />
          </div>

          {/* Safety Policy Notice */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
            <span>
              Safeguard active: Applications are never marked{" "}
              <strong className="text-foreground">Applied</strong> without
              confirmed submission, and CAPTCHA / MFA / platform restrictions
              are never bypassed.
            </span>
          </div>

          {/* Matching Jobs Launcher */}
          {showMatchingJobs ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div className="space-y-1">
                  <CardTitle className="text-base">
                    Matching Jobs Ready to Prepare
                  </CardTitle>
                  <CardDescription>
                    Ranked by job match score. Duplicate applications are
                    automatically detected.
                  </CardDescription>
                </div>
                <Badge variant="secondary">{matchingJobs.length} jobs</Badge>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2">
                {matchingJobs.slice(0, 6).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between gap-3 rounded-xl border bg-background/60 p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">
                          {job.title}
                        </p>
                        <Badge variant="outline" className="text-[10px]">
                          {job.matchScore}% match
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {job.company.name} · {job.location} ({job.workMode})
                      </p>
                    </div>

                    {job.existingApplication ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <ApplicationStatusBadge
                          status={job.existingApplication.status}
                        />
                        <Button size="sm" variant="outline" asChild>
                          <Link
                            href={`/applications/${job.existingApplication.id}`}
                          >
                            Open
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        disabled={preparingJobId === job.id}
                        onClick={() => void handlePrepare(job)}
                        className="shrink-0"
                      >
                        {preparingJobId === job.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Prepare
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* Daily Application Report */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-base">
                  Daily Application Report
                </CardTitle>
                <CardDescription>
                  Daily breakdown of confirmed submissions, pending approvals,
                  failures, and activity logs.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <Input
                  type="date"
                  aria-label="Daily report date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="h-8 w-40 text-xs"
                />
              </div>
            </CardHeader>
            {dailyReport ? (
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    {
                      label: "Confirmed Applied",
                      val: dailyReport.summary.confirmedApplied,
                    },
                    {
                      label: "Pending Approval",
                      val: dailyReport.summary.pendingApproval,
                    },
                    {
                      label: "Ready to Apply",
                      val: dailyReport.summary.readyToApply,
                    },
                    { label: "Failed", val: dailyReport.summary.failed },
                    { label: "Interviews", val: dailyReport.summary.interviews },
                    {
                      label: "Activity Logs",
                      val: dailyReport.summary.activityLogsCount,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg border bg-muted/20 p-3"
                    >
                      <p className="text-[11px] text-muted-foreground">
                        {item.label}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-foreground">
                        {item.val}
                      </p>
                    </div>
                  ))}
                </div>

                {dailyReport.logs.length > 0 ? (
                  <div className="space-y-1.5 rounded-lg border bg-background/60 p-3">
                    <p className="text-xs font-medium text-foreground">
                      Activity on {dailyReport.date}
                    </p>
                    <div className="divide-y divide-border">
                      {dailyReport.logs.slice(0, 5).map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-col gap-0.5 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <span className="font-medium text-foreground">
                            {log.title}
                          </span>
                          <span className="text-muted-foreground">
                            {new Date(log.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            ) : null}
          </Card>

          {/* Applications History & Filters */}
          <Card>
            <CardHeader className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">
                    Application History
                  </CardTitle>
                  <Badge variant="outline">{applications.length} shown</Badge>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search company, role, URL..."
                    className="pl-8"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    statusFilter === "ALL"
                      ? "border-primary bg-primary/15 text-foreground"
                      : "bg-muted/30 text-muted-foreground hover:text-foreground"
                  )}
                >
                  All ({totalCount})
                </button>
                {ALL_APPLICATION_STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                      statusFilter === st
                        ? "border-primary bg-primary/15 text-foreground"
                        : "bg-muted/30 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {APPLICATION_STATUS_META[st].label} ({statusCounts[st] ?? 0})
                  </button>
                ))}
              </div>
            </CardHeader>

            <CardContent className="px-0 pb-2">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-6">Company & Role</TableHead>
                    <TableHead>Job URL</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Submission Result</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="pr-6 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                        Loading applications...
                      </TableCell>
                    </TableRow>
                  ) : applications.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={6} className="p-6">
                        <EmptyState
                          icon={FileText}
                          title="No applications match your filters"
                          description="Prepare an application from Matching Jobs above or clear the status/search filter."
                        />
                      </TableCell>
                    </TableRow>
                  ) : (
                    applications.map((app) => {
                      const company = app.companyName ?? app.job.company.name;
                      const title = app.jobTitle ?? app.job.title;
                      const url = app.jobUrl ?? app.job.sourceUrl;

                      return (
                        <TableRow key={app.id}>
                          <TableCell className="pl-6">
                            <div className="space-y-0.5">
                              <Link
                                href={`/applications/${app.id}`}
                                className="font-medium text-foreground hover:text-primary hover:underline"
                              >
                                {title}
                              </Link>
                              <p className="text-xs text-muted-foreground">
                                {company}
                                {app.resume ? ` · ${app.resume.fileName}` : ""}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell>
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                Open URL
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                —
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <ApplicationStatusBadge status={app.status} />
                          </TableCell>
                          <TableCell className="max-w-[260px] text-xs text-muted-foreground">
                            {app.failureReason ? (
                              <span className="text-destructive">
                                {app.failureReason}
                              </span>
                            ) : app.submissionConfirmed ? (
                              <span className="text-emerald-500">
                                Confirmed ({app.submissionChannel ?? "Manual"})
                              </span>
                            ) : (
                              <span>
                                {app.employerResponse ?? "Not yet submitted"}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {new Date(app.appliedAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                            })}
                          </TableCell>
                          <TableCell className="pr-6 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {app.status === "PENDING_APPROVAL" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleApprove(app.id)}
                                >
                                  Approve
                                </Button>
                              ) : null}

                              {app.status === "READY_TO_APPLY" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() =>
                                    void handleConfirmSubmitted(app.id)
                                  }
                                >
                                  Confirm Applied
                                </Button>
                              ) : null}

                              <Button
                                size="sm"
                                variant="ghost"
                                asChild
                                aria-label="View details"
                              >
                                <Link href={`/applications/${app.id}`}>
                                  <Eye className="h-3.5 w-3.5" />
                                  Details
                                </Link>
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="Delete application"
                                onClick={() => void handleDelete(app.id)}
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
