import type { Metadata } from "next";
import { CheckCircle2, Clock, Plus, Send, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";

export const metadata: Metadata = {
  title: "Applications",
};

export default function ApplicationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        description="Track active submissions, interview stages, and follow-up milestones."
        actions={
          <Button size="sm">
            <Plus className="h-4 w-4" />
            Log Application
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Drafts"
          value="0"
          helper="Prepared, not yet submitted"
          icon={Clock}
        />
        <StatCard
          title="Submitted"
          value="0"
          helper="Awaiting recruiter review"
          icon={Send}
        />
        <StatCard
          title="Interviews"
          value="0"
          helper="Active interview loops"
          icon={Sparkles}
        />
        <StatCard
          title="Offers"
          value="0"
          helper="Completed pipelines"
          icon={CheckCircle2}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Application Pipeline</CardTitle>
            <Badge variant="outline">Placeholder</Badge>
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6">Position</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Resume Version</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead className="pr-6 text-right">Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="p-6">
                  <EmptyState
                    icon={Send}
                    title="No applications tracked yet"
                    description="Connect your application workflow or log submissions manually to monitor every stage here."
                  />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
