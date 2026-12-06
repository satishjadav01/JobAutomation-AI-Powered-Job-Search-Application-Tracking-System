"use client";

import * as React from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChartTooltip } from "@/components/dashboard/chart-tooltip";
import { cn } from "@/lib/utils";
import type { ApplicationStatus, DashboardMetrics } from "@/types/dashboard";

interface ApplicationStatusChartProps {
  metrics: DashboardMetrics;
  activeStatusFilter: ApplicationStatus | "All";
  onSelectStatus: (status: ApplicationStatus | "All") => void;
}

interface StatusSlice {
  name: ApplicationStatus;
  value: number;
  color: string;
}

export function ApplicationStatusChart({
  metrics,
  activeStatusFilter,
  onSelectStatus,
}: ApplicationStatusChartProps) {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const slices: StatusSlice[] = [
    {
      name: "Successful",
      value: metrics.successfulApplications,
      color: "#10b981",
    },
    {
      name: "Interview",
      value: metrics.interviews,
      color: "#6366f1",
    },
    {
      name: "Pending",
      value: metrics.pendingApplications,
      color: "#f59e0b",
    },
    {
      name: "Rejected",
      value: metrics.rejections,
      color: "#f43f5e",
    },
  ];

  const total = slices.reduce((acc, item) => acc + item.value, 0);

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Application Status</CardTitle>
        <CardDescription>
          Pipeline distribution — click a status to filter tables
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-2">
        <div className="relative h-[200px] w-full">
          {mounted ? (
            <>
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Tooltip content={<ChartTooltip />} />
                  <Pie
                    data={slices}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={3}
                    strokeWidth={0}
                  >
                    {slices.map((entry) => {
                      const isDimmed =
                        activeStatusFilter !== "All" &&
                        activeStatusFilter !== entry.name;
                      return (
                        <Cell
                          key={entry.name}
                          fill={entry.color}
                          opacity={isDimmed ? 0.3 : 1}
                          className="cursor-pointer transition-opacity"
                          onClick={() =>
                            onSelectStatus(
                              activeStatusFilter === entry.name
                                ? "All"
                                : entry.name
                            )
                          }
                        />
                      );
                    })}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-semibold tracking-tight text-foreground">
                  {total}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Applications
                </span>
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
              Loading status chart...
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {slices.map((slice) => {
            const pct = total > 0 ? Math.round((slice.value / total) * 100) : 0;
            const isSelected = activeStatusFilter === slice.name;

            return (
              <button
                key={slice.name}
                type="button"
                onClick={() =>
                  onSelectStatus(isSelected ? "All" : slice.name)
                }
                className={cn(
                  "flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                  isSelected
                    ? "border-primary bg-primary/10 text-foreground"
                    : "bg-muted/20 text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  {slice.name}
                </span>
                <span className="font-mono text-[11px]">
                  {slice.value} ({pct}%)
                </span>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
