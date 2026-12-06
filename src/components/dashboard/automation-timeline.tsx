"use client";

import {
  BellRing,
  CheckCircle2,
  Compass,
  FileText,
  Send,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { AutomationEvent, TimelineCategory } from "@/types/dashboard";

interface AutomationTimelineProps {
  events: AutomationEvent[];
  categoryFilter: TimelineCategory | "All";
  onCategoryChange: (category: TimelineCategory | "All") => void;
}

const CATEGORIES: (TimelineCategory | "All")[] = [
  "All",
  "Discovery",
  "Application",
  "Response",
  "Resume",
];

const CATEGORY_ICON: Record<TimelineCategory, typeof Compass> = {
  Discovery: Compass,
  Application: Send,
  Response: BellRing,
  Resume: FileText,
};

const CATEGORY_BADGE: Record<
  TimelineCategory,
  "info" | "secondary" | "success" | "warning"
> = {
  Discovery: "info",
  Application: "secondary",
  Response: "success",
  Resume: "warning",
};

export function AutomationTimeline({
  events,
  categoryFilter,
  onCategoryChange,
}: AutomationTimelineProps) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-col gap-3 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="text-base">Automation Activity Timeline</CardTitle>
          <CardDescription>
            Sample event stream across discovery, resumes, and responses.
          </CardDescription>
        </div>

        <div
          role="group"
          aria-label="Filter timeline by category"
          className="inline-flex flex-wrap rounded-lg border bg-muted/40 p-0.5"
        >
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => onCategoryChange(category)}
              className={cn(
                "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                categoryFilter === category
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {category}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="flex-1 pt-2">
        {events.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed text-center text-sm text-muted-foreground">
            <Sparkles className="mb-2 h-5 w-5 opacity-60" />
            <p>No timeline events match the selected filters.</p>
          </div>
        ) : (
          <ol className="relative ml-3 space-y-5 border-l border-border pl-6">
            {events.map((event) => {
              const Icon = CATEGORY_ICON[event.category];
              return (
                <li key={event.id} className="relative">
                  <span
                    className={cn(
                      "absolute -left-[35px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border bg-background",
                      event.status === "attention"
                        ? "border-emerald-500/40 text-emerald-500"
                        : event.status === "active"
                          ? "border-primary/40 text-primary"
                          : "border-border text-muted-foreground"
                    )}
                  >
                    {event.status === "completed" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    ) : (
                      <Icon className="h-3.5 w-3.5" />
                    )}
                  </span>

                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-foreground">
                        {event.title}
                      </p>
                      <Badge
                        variant={CATEGORY_BADGE[event.category]}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {event.category}
                      </Badge>
                    </div>
                    <time className="font-mono text-[11px] text-muted-foreground">
                      {event.timestamp}
                    </time>
                  </div>

                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {event.description}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
