"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Bookmark, ExternalLink, Sparkles } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface RecommendationItem {
  id: string;
  score: number;
  category: string;
  explanation?: string | null;
  missingSkills?: string[];
  isSaved?: boolean;
  job: {
    id: string;
    title: string;
    location: string;
    workMode: string;
    sourceUrl?: string | null;
    company: { name: string };
  };
}

const PREVIEW_RECS: RecommendationItem[] = [
  {
    id: "preview-1",
    score: 94,
    category: "BEST_MATCH",
    explanation: "Strong alignment with React, Next.js, TypeScript, and remote SaaS systems.",
    missingSkills: ["GraphQL"],
    job: {
      id: "p1",
      title: "Senior Full-Stack Engineer",
      location: "Remote (Worldwide)",
      workMode: "REMOTE",
      company: { name: "Linear" },
    },
  },
  {
    id: "preview-2",
    score: 88,
    category: "EXCELLENT",
    explanation: "Matches Node.js, PostgreSQL, and distributed worker experience.",
    missingSkills: ["Terraform"],
    job: {
      id: "p2",
      title: "Staff Frontend Systems Engineer",
      location: "San Francisco / Remote",
      workMode: "HYBRID",
      company: { name: "Vercel" },
    },
  },
  {
    id: "preview-3",
    score: 84,
    category: "REMOTE",
    explanation: "High overlap in TypeScript APIs and SaaS product architecture.",
    missingSkills: ["Kubernetes"],
    job: {
      id: "p3",
      title: "Product Engineer",
      location: "Remote",
      workMode: "REMOTE",
      company: { name: "Stripe" },
    },
  },
];

export function AiRecommendationsPanel() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [items, setItems] = React.useState<RecommendationItem[]>([]);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!user) {
      setItems(PREVIEW_RECS);
      return;
    }

    let cancelled = false;
    setLoading(true);
    apiRequest<{ recommendations: RecommendationItem[] }>("/recommendations/top?limit=4")
      .then((res) => {
        if (!cancelled) {
          setItems(res.recommendations ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleSave = async (id: string) => {
    if (!user) return;
    try {
      await apiRequest(`/recommendations/${id}/save`, { method: "POST" });
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isSaved: true } : item))
      );
      toast({
        title: "Saved recommendation",
        description: "Added to your saved recommendations list.",
        variant: "success",
      });
    } catch {
      toast({
        title: "Could not save recommendation",
        variant: "error",
      });
    }
  };

  return (
    <Card className="border-border/80 bg-card/90">
      <CardHeader className="flex flex-col gap-2 space-y-0 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              AI Recommendations & Match Scores
            </CardTitle>
            <Badge variant="secondary" className="bg-primary/10 text-[10px] text-primary">
              {user ? "Live AI Scoring" : "Preview"}
            </Badge>
          </div>
          <CardDescription>
            Top roles ranked by skills, experience, location, and resume compatibility.
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/recommendations">
            View All
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="grid gap-3 md:grid-cols-2">
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-28 w-full rounded-xl" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
            No recommendations generated yet.{" "}
            <Link href="/recommendations" className="font-medium text-primary underline">
              Generate recommendations
            </Link>{" "}
            from your discovered jobs.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {items.slice(0, 4).map((rec) => {
              const score = Math.round(rec.score);
              return (
                <div
                  key={rec.id}
                  className="group flex flex-col justify-between rounded-xl border border-border/80 bg-background/60 p-4 transition-all hover:border-primary/40 hover:shadow-sm"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {rec.job.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {rec.job.company.name} · {rec.job.location}
                        </p>
                      </div>
                      <Badge
                        variant={score >= 85 ? "success" : score >= 70 ? "info" : "secondary"}
                        className="shrink-0 font-semibold"
                      >
                        {score}% Match
                      </Badge>
                    </div>

                    {/* Match score visualization bar */}
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            score >= 85
                              ? "bg-emerald-500"
                              : score >= 70
                                ? "bg-primary"
                                : "bg-amber-500"
                          )}
                          style={{ width: `${Math.min(100, Math.max(8, score))}%` }}
                        />
                      </div>
                    </div>

                    {rec.explanation ? (
                      <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                        {rec.explanation}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 pt-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant="outline" className="text-[10px]">
                        {rec.job.workMode}
                      </Badge>
                      {(rec.missingSkills ?? []).slice(0, 2).map((skill) => (
                        <Badge
                          key={skill}
                          variant="secondary"
                          className="text-[10px] text-muted-foreground"
                        >
                          +{skill}
                        </Badge>
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      {user ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={rec.isSaved}
                          onClick={() => handleSave(rec.id)}
                          className="h-7 px-2 text-xs"
                        >
                          <Bookmark className="mr-1 h-3 w-3" />
                          {rec.isSaved ? "Saved" : "Save"}
                        </Button>
                      ) : null}
                      {rec.job.sourceUrl ? (
                        <Button
                          asChild
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                        >
                          <a
                            href={rec.job.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Apply
                            <ExternalLink className="ml-1 h-3 w-3" />
                          </a>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
