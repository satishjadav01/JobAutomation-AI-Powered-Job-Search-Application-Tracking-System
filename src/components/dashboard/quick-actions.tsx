"use client";

import Link from "next/link";
import {
  BarChart3,
  Briefcase,
  Download,
  FileText,
  Mail,
  Send,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface QuickActionsProps {
  onExportCsv: () => void;
  onFilterInterviews: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export function QuickActions({
  onExportCsv,
  onFilterInterviews,
  hasActiveFilters,
  onResetFilters,
}: QuickActionsProps) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Quick Actions
          </span>
          <Button size="sm" asChild>
            <Link href="/jobs">
              <Briefcase className="h-3.5 w-3.5" />
              Explore Jobs
            </Link>
          </Button>
          <Button size="sm" variant="secondary" asChild>
            <Link href="/applications">
              <Send className="h-3.5 w-3.5" />
              Review Applications
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/resume">
              <FileText className="h-3.5 w-3.5" />
              Tailor Resume
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/emails">
              <Mail className="h-3.5 w-3.5" />
              Check Replies
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/analytics">
              <BarChart3 className="h-3.5 w-3.5" />
              Full Analytics
            </Link>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onFilterInterviews}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Active Interviews
          </Button>
          {hasActiveFilters ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onResetFilters}
            >
              Reset Filters
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onExportCsv}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
