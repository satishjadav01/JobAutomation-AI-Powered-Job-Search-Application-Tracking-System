"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Bookmark, Briefcase, MapPin } from "lucide-react";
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
import type { JobOpening, JobOpeningStatus, WorkMode } from "@/types/dashboard";

interface RecentJobsTableProps {
  jobs: JobOpening[];
  workModeFilter: WorkMode | "All";
  onWorkModeChange: (mode: WorkMode | "All") => void;
  onResetFilters: () => void;
}

const WORK_MODES: (WorkMode | "All")[] = ["All", "Remote", "Hybrid", "Onsite"];

const STATUS_BADGE_MAP: Record<
  JobOpeningStatus,
  "info" | "warning" | "success"
> = {
  New: "info",
  Shortlisted: "warning",
  Applied: "success",
};

export function RecentJobsTable({
  jobs,
  workModeFilter,
  onWorkModeChange,
  onResetFilters,
}: RecentJobsTableProps) {
  const [bookmarkedIds, setBookmarkedIds] = React.useState<Set<string>>(
    () => new Set(["job-1", "job-4"])
  );

  const toggleBookmark = (id: string) => {
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Recent Job Openings</CardTitle>
            <Badge variant="secondary">{jobs.length}</Badge>
          </div>
          <CardDescription>
            Newly discovered openings ranked by profile match score.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter jobs by work mode"
            className="inline-flex rounded-lg border bg-muted/40 p-0.5"
          >
            {WORK_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onWorkModeChange(mode)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  workModeFilter === mode
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode}
              </button>
            ))}
          </div>

          <Button variant="ghost" size="sm" asChild>
            <Link href="/jobs">
              All jobs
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
              <TableHead className="hidden md:table-cell">Location</TableHead>
              <TableHead className="hidden lg:table-cell">Compensation</TableHead>
              <TableHead>Match</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4 text-right sm:pr-6">Save</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                    <Briefcase className="h-5 w-5 opacity-60" />
                    <p>No job openings match the active search or filters.</p>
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
              jobs.map((job) => {
                const isSaved = bookmarkedIds.has(job.id);
                return (
                  <TableRow key={job.id}>
                    <TableCell className="pl-4 sm:pl-6">
                      <div className="space-y-0.5">
                        <p className="font-medium text-foreground">
                          {job.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {job.company} · {job.source} · {job.postedAt}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {job.location}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {job.workMode}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs text-foreground lg:table-cell">
                      {job.salary}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${job.matchScore}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs font-medium text-foreground">
                          {job.matchScore}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_BADGE_MAP[job.status]}>
                        {job.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="pr-4 text-right sm:pr-6">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={
                          isSaved ? `Unsave ${job.title}` : `Save ${job.title}`
                        }
                        onClick={() => toggleBookmark(job.id)}
                        className={cn(
                          "h-8 w-8",
                          isSaved ? "text-primary" : "text-muted-foreground"
                        )}
                      >
                        <Bookmark
                          className={cn("h-4 w-4", isSaved && "fill-current")}
                        />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
