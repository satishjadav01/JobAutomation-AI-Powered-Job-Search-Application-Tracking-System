"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Calendar, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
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
import { cn } from "@/lib/utils";
import type {
  ApplicationStatus,
  DateRangeKey,
  TimelineCategory,
  WorkMode,
} from "@/types/dashboard";

export function DashboardView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";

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

  // Keep local search synced when user searches from the global header
  React.useEffect(() => {
    setSearchQuery(urlQuery);
  }, [urlQuery]);

  const activeRangeOption =
    DATE_RANGE_OPTIONS.find((item) => item.key === dateRange) ??
    DATE_RANGE_OPTIONS[1];

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredJobs = React.useMemo(() => {
    return RECENT_JOB_OPENINGS.filter((job) => {
      if (job.daysAgo > activeRangeOption.maxDays) return false;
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
  }, [activeRangeOption.maxDays, workModeFilter, normalizedQuery]);

  const filteredApplications = React.useMemo(() => {
    return RECENT_APPLICATIONS.filter((app) => {
      if (app.daysAgo > activeRangeOption.maxDays) return false;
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
  }, [activeRangeOption.maxDays, statusFilter, normalizedQuery]);

  const filteredTimeline = React.useMemo(() => {
    return AUTOMATION_TIMELINE.filter((evt) => {
      if (evt.daysAgo > activeRangeOption.maxDays) return false;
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
  }, [activeRangeOption.maxDays, timelineCategory, normalizedQuery]);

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
      router.replace("/");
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

  const metrics = METRICS_BY_RANGE[dateRange];
  const dailyActivity = DAILY_ACTIVITY_BY_RANGE[dateRange];
  const weeklySearch = WEEKLY_SEARCH_BY_RANGE[dateRange];

  return (
    <div className="space-y-6">
      {/* Header + Date Range & Search Controls */}
      <div className="flex flex-col gap-4 border-b pb-5 lg:flex-row lg:items-end lg:justify-between">
        <PageHeader
          title="Dashboard"
          description="Monitor job discovery, outbound applications, employer responses, and pipeline velocity."
        />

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
                  if (urlQuery) router.replace("/");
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
    </div>
  );
}
