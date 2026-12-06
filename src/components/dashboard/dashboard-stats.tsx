"use client";

import type { LucideIcon } from "lucide-react";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  MessageSquareReply,
  Send,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ApplicationStatus, DashboardMetrics } from "@/types/dashboard";

interface DashboardStatsProps {
  metrics: DashboardMetrics;
  activeStatusFilter: ApplicationStatus | "All";
  onSelectStatus?: (status: ApplicationStatus | "All") => void;
}

interface StatDefinition {
  id: string;
  label: string;
  value: number;
  delta: string;
  icon: LucideIcon;
  accentClass: string;
  badgeVariant: "secondary" | "success" | "warning" | "info" | "destructive";
  colSpan: string;
  filterStatus?: ApplicationStatus;
}

export function DashboardStats({
  metrics,
  activeStatusFilter,
  onSelectStatus,
}: DashboardStatsProps) {
  const stats: StatDefinition[] = [
    {
      id: "jobs-found",
      label: "Total Jobs Found",
      value: metrics.totalJobsFound,
      delta: metrics.jobsDelta,
      icon: Briefcase,
      accentClass: "bg-primary/10 text-primary",
      badgeVariant: "secondary",
      colSpan: "lg:col-span-3",
    },
    {
      id: "total-applications",
      label: "Total Applications",
      value: metrics.totalApplications,
      delta: metrics.applicationsDelta,
      icon: Send,
      accentClass: "bg-sky-500/10 text-sky-500",
      badgeVariant: "info",
      colSpan: "lg:col-span-3",
    },
    {
      id: "successful-applications",
      label: "Successful Applications",
      value: metrics.successfulApplications,
      delta: metrics.successfulDelta,
      icon: CheckCircle2,
      accentClass: "bg-emerald-500/10 text-emerald-500",
      badgeVariant: "success",
      colSpan: "lg:col-span-3",
      filterStatus: "Successful",
    },
    {
      id: "pending-applications",
      label: "Pending Applications",
      value: metrics.pendingApplications,
      delta: metrics.pendingDelta,
      icon: Clock,
      accentClass: "bg-amber-500/10 text-amber-500",
      badgeVariant: "warning",
      colSpan: "lg:col-span-3",
      filterStatus: "Pending",
    },
    {
      id: "interviews",
      label: "Interviews",
      value: metrics.interviews,
      delta: metrics.interviewsDelta,
      icon: Sparkles,
      accentClass: "bg-violet-500/10 text-violet-500",
      badgeVariant: "info",
      colSpan: "lg:col-span-4",
      filterStatus: "Interview",
    },
    {
      id: "rejections",
      label: "Rejections",
      value: metrics.rejections,
      delta: metrics.rejectionsDelta,
      icon: XCircle,
      accentClass: "bg-rose-500/10 text-rose-500",
      badgeVariant: "destructive",
      colSpan: "lg:col-span-4",
      filterStatus: "Rejected",
    },
    {
      id: "employer-responses",
      label: "Employer Responses",
      value: metrics.employerResponses,
      delta: metrics.responsesDelta,
      icon: MessageSquareReply,
      accentClass: "bg-emerald-500/10 text-emerald-500",
      badgeVariant: "success",
      colSpan: "lg:col-span-4",
    },
  ];

  return (
    <section
      aria-label="Dashboard statistics"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12"
    >
      {stats.map((stat) => {
        const Icon = stat.icon;
        const isClickable = Boolean(stat.filterStatus && onSelectStatus);
        const isSelected =
          stat.filterStatus !== undefined &&
          activeStatusFilter === stat.filterStatus;

        return (
          <Card
            key={stat.id}
            onClick={() => {
              if (!stat.filterStatus || !onSelectStatus) return;
              onSelectStatus(
                activeStatusFilter === stat.filterStatus
                  ? "All"
                  : stat.filterStatus
              );
            }}
            role={isClickable ? "button" : undefined}
            tabIndex={isClickable ? 0 : undefined}
            onKeyDown={(e) => {
              if (!isClickable || !stat.filterStatus || !onSelectStatus) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectStatus(
                  activeStatusFilter === stat.filterStatus
                    ? "All"
                    : stat.filterStatus
                );
              }
            }}
            className={cn(
              stat.colSpan,
              "transition-all duration-150",
              isClickable &&
                "cursor-pointer hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isSelected && "border-primary ring-1 ring-primary/40"
            )}
          >
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    {stat.label}
                  </p>
                  <p className="text-2xl font-semibold tracking-tight text-foreground">
                    {stat.value.toLocaleString()}
                  </p>
                </div>
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    stat.accentClass
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <Badge
                  variant={stat.badgeVariant}
                  className="px-2 py-0.5 text-[11px] font-medium"
                >
                  {stat.delta}
                </Badge>
                {stat.filterStatus ? (
                  <span className="text-[11px] text-muted-foreground">
                    {isSelected ? "Filtered" : "Click to filter"}
                  </span>
                ) : null}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
