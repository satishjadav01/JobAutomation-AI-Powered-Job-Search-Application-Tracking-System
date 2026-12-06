import type { Metadata } from "next";
import {
  Activity,
  BarChart3,
  Clock,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";

export const metadata: Metadata = {
  title: "Analytics",
};

export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Measure response rates, interview conversion, and pipeline velocity over time."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Response Rate"
          value="—"
          helper="Requires application history"
          icon={TrendingUp}
        />
        <StatCard
          title="Interview Conversion"
          value="—"
          helper="No interview stages logged"
          icon={Activity}
        />
        <StatCard
          title="Avg. Time to Reply"
          value="—"
          helper="Measured in business days"
          icon={Clock}
        />
        <StatCard
          title="Weekly Submissions"
          value="0"
          helper="Current 7-day window"
          icon={BarChart3}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base">Application Funnel</CardTitle>
              <CardDescription>
                Conversion across saved, applied, interview, and offer stages.
              </CardDescription>
            </div>
            <Badge variant="secondary">Placeholder</Badge>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={BarChart3}
              title="No funnel data available"
              description="Metrics will populate once applications and stage transitions are recorded."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base">Weekly Activity</CardTitle>
              <CardDescription>
                Submission cadence and recruiter response volume.
              </CardDescription>
            </div>
            <Badge variant="secondary">Placeholder</Badge>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={TrendingUp}
              title="No timeline metrics yet"
              description="Activity charts are intentionally blank until real workspace events exist."
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
