"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  Clock,
  LogIn,
  Mail,
  Send,
  TrendingUp,
} from "lucide-react";
import { DailyActivityChart } from "@/components/dashboard/daily-activity-chart";
import { WeeklySearchChart } from "@/components/dashboard/weekly-search-chart";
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
import { DATE_RANGE_OPTIONS } from "@/data/dashboard-sample";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  DailyActivityPoint,
  DateRangeKey,
  WeeklySearchPoint,
} from "@/types/dashboard";

interface AnalyticsSummaryResponse {
  range: DateRangeKey;
  metrics: {
    totalJobsFound: number;
    totalApplications: number;
    successfulApplications: number;
    pendingApplications: number;
    interviews: number;
    rejections: number;
    employerResponses: number;
    responsesDelta: string;
    interviewsDelta: string;
  };
  dailyActivity: DailyActivityPoint[];
  weeklySearch: WeeklySearchPoint[];
  applications: {
    id: string;
    status: string;
    submissionConfirmed: boolean;
    appliedAt: string;
  }[];
  emailStats?: {
    totalResponses: number;
    interviewInvitations: number;
    rejections: number;
    applicationConfirmations: number;
    pendingResponses: number;
  };
  automation?: {
    jobsFoundToday: number;
    newMatchingJobs: number;
    applicationsSubmittedToday: number;
    recruiterEmailsSentToday: number;
    failedTasks: number;
  };
}

export function AnalyticsView() {
  const { user, isLoading: authLoading } = useAuth();
  const [range, setRange] = React.useState<DateRangeKey>("30d");
  const [data, setData] = React.useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!user) {
      setData(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    apiRequest<AnalyticsSummaryResponse>(`/dashboard/summary?range=${range}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, range]);

  const activeRange =
    DATE_RANGE_OPTIONS.find((item) => item.key === range) ??
    DATE_RANGE_OPTIONS[1];

  const totalApps = data?.metrics.totalApplications ?? 0;
  const confirmedApps =
    data?.applications.filter((a) => a.submissionConfirmed).length ?? 0;
  const responseRate =
    totalApps > 0
      ? `${(((data?.metrics.employerResponses ?? 0) / totalApps) * 100).toFixed(1)}%`
      : "0.0%";
  const interviewRate =
    totalApps > 0
      ? `${(((data?.metrics.interviews ?? 0) / totalApps) * 100).toFixed(1)}%`
      : "0.0%";

  const funnelStages = [
    {
      label: "Discovered Jobs",
      count: data?.metrics.totalJobsFound ?? 0,
    },
    {
      label: "Pending / Queued",
      count: data?.metrics.pendingApplications ?? 0,
    },
    {
      label: "Confirmed Applied",
      count: confirmedApps,
    },
    {
      label: "Employer Responses",
      count: data?.metrics.employerResponses ?? 0,
    },
    {
      label: "Interviews",
      count: data?.metrics.interviews ?? 0,
    },
    {
      label: "Selected / Offers",
      count: data?.metrics.successfulApplications ?? 0,
    },
    {
      label: "Rejected / Failed",
      count: data?.metrics.rejections ?? 0,
    },
  ];

  const maxFunnel = Math.max(1, ...funnelStages.map((s) => s.count));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Live conversion funnel, response rates, and hourly automation performance from PostgreSQL."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : (
            <div className="inline-flex items-center rounded-lg border bg-muted/40 p-1">
              {DATE_RANGE_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setRange(option.key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    range === option.key
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {option.shortLabel}
                </button>
              ))}
            </div>
          )
        }
      />

      {!authLoading && !user ? (
        <EmptyState
          icon={BarChart3}
          title="Sign in to view live analytics"
          description="Connect your account to inspect conversion rates, funnel stages, and daily activity from PostgreSQL."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Response Rate"
              value={responseRate}
              helper={`${data?.metrics.employerResponses ?? 0} of ${totalApps} applications`}
              icon={TrendingUp}
            />
            <StatCard
              title="Interview Conversion"
              value={interviewRate}
              helper={`${data?.metrics.interviews ?? 0} interview stage(s)`}
              icon={Activity}
            />
            <StatCard
              title="Recruiter Emails Sent Today"
              value={String(data?.automation?.recruiterEmailsSentToday ?? 0)}
              helper={`${data?.automation?.applicationsSubmittedToday ?? 0} confirmed today`}
              icon={Send}
            />
            <StatCard
              title="Inbox Responses"
              value={String(data?.emailStats?.totalResponses ?? 0)}
              helper={`${data?.emailStats?.interviewInvitations ?? 0} interviews · ${data?.emailStats?.applicationConfirmations ?? 0} confirmations`}
              icon={Mail}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div className="space-y-1">
                  <CardTitle className="text-base">Application Funnel</CardTitle>
                  <CardDescription>
                    Pipeline conversion over {activeRange.label.toLowerCase()}.
                  </CardDescription>
                </div>
                <Badge variant="outline">
                  {loading ? "Syncing..." : "Live PostgreSQL"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                {funnelStages.map((stage) => {
                  const widthPct = Math.round((stage.count / maxFunnel) * 100);
                  return (
                    <div key={stage.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-foreground">
                          {stage.label}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {stage.count}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.max(stage.count > 0 ? 4 : 0, widthPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <div className="space-y-6 lg:col-span-7">
              {data && data.dailyActivity.length > 0 ? (
                <DailyActivityChart
                  data={data.dailyActivity}
                  rangeLabel={activeRange.label}
                />
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Daily Activity</CardTitle>
                    <CardDescription>
                      Application and response cadence for {activeRange.label}.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <EmptyState
                      icon={Clock}
                      title="No application activity in this window"
                      description="Prepare or send applications from /jobs or /applications to populate daily timeline charts."
                    />
                  </CardContent>
                </Card>
              )}

              {data && data.weeklySearch.length > 0 ? (
                <WeeklySearchChart
                  data={data.weeklySearch}
                  rangeLabel={activeRange.label}
                />
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
