"use client";

import Link from "next/link";
import { ArrowRight, FileText, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { ApplicationStatus, RecentApplication } from "@/types/dashboard";

interface RecentApplicationsTableProps {
  applications: RecentApplication[];
  statusFilter: ApplicationStatus | "All";
  onStatusChange: (status: ApplicationStatus | "All") => void;
  onResetFilters: () => void;
}

const STATUS_OPTIONS: (ApplicationStatus | "All")[] = [
  "All",
  "Successful",
  "Interview",
  "Pending",
  "Rejected",
];

const STATUS_VARIANT: Record<
  ApplicationStatus,
  "success" | "info" | "warning" | "destructive"
> = {
  Successful: "success",
  Interview: "info",
  Pending: "warning",
  Rejected: "destructive",
};

export function RecentApplicationsTable({
  applications,
  statusFilter,
  onStatusChange,
  onResetFilters,
}: RecentApplicationsTableProps) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Recent Applications</CardTitle>
            <Badge variant="secondary">{applications.length}</Badge>
          </div>
          <CardDescription>
            Submitted roles, tailored resume versions, and employer responses.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter applications by status"
            className="inline-flex flex-wrap rounded-lg border bg-muted/40 p-0.5"
          >
            {STATUS_OPTIONS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => onStatusChange(status)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  statusFilter === status
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {status}
              </button>
            ))}
          </div>

          <Button variant="ghost" size="sm" asChild>
            <Link href="/applications">
              Pipeline
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="px-0 pb-2">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4 sm:pl-6">Role &amp; Company</TableHead>
              <TableHead className="hidden md:table-cell">Resume Version</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden lg:table-cell">Employer Response</TableHead>
              <TableHead className="pr-4 text-right sm:pr-6">Applied</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {applications.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="py-10 text-center">
                  <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                    <Send className="h-5 w-5 opacity-60" />
                    <p>No applications match the active search or status filter.</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onResetFilters}
                    >
                      Clear filters
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              applications.map((app) => (
                <TableRow key={app.id}>
                  <TableCell className="pl-4 sm:pl-6">
                    <div className="space-y-0.5">
                      <p className="font-medium text-foreground">{app.role}</p>
                      <p className="text-xs text-muted-foreground">
                        {app.company}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                      <FileText className="h-3.5 w-3.5 text-primary/80" />
                      {app.resumeVersion}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[app.status]}>
                      {app.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                    {app.employerResponse}
                  </TableCell>
                  <TableCell className="pr-4 text-right font-mono text-xs text-muted-foreground sm:pr-6">
                    {app.appliedAt}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
