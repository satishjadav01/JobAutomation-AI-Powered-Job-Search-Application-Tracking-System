"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogIn,
  MapPin,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type CategoryKey =
  | ""
  | "BEST_MATCH"
  | "EXCELLENT_OPPORTUNITY"
  | "RECENTLY_DISCOVERED"
  | "REMOTE_OPPORTUNITY"
  | "RECOMMENDED_STARTUP"
  | "HIGH_SALARY"
  | "SKILLS_BASED";

const CATEGORIES: { key: CategoryKey; label: string }[] = [
  { key: "", label: "All Recommendations" },
  { key: "EXCELLENT_OPPORTUNITY", label: "Excellent Opportunities" },
  { key: "BEST_MATCH", label: "Best Matches" },
  { key: "RECENTLY_DISCOVERED", label: "Recently Discovered" },
  { key: "REMOTE_OPPORTUNITY", label: "Remote Opportunities" },
  { key: "RECOMMENDED_STARTUP", label: "Recommended Startups" },
  { key: "HIGH_SALARY", label: "High Salary" },
  { key: "SKILLS_BASED", label: "Skills-Based" },
];

interface RecommendationItem {
  id: string;
  jobId: string;
  score: number;
  category: string;
  explanation: string;
  matchedSkills: string[];
  missingSkills: string[];
  isSaved: boolean;
  clickedAt?: string | null;
  job: {
    id: string;
    title: string;
    location: string;
    country?: string | null;
    workMode: "REMOTE" | "HYBRID" | "ONSITE";
    salaryDisplay?: string | null;
    experienceRequired?: string | null;
    source: string;
    sourceUrl?: string | null;
    postedAt: string;
    company: { name: string };
  };
}

interface RecommendationStats {
  active: number;
  saved: number;
  dismissed: number;
  clicked: number;
  appliedConversions: number;
  byCategory: Record<string, number>;
}

export function RecommendationsView() {
  const { user, isLoading: authLoading } = useAuth();
  const [items, setItems] = React.useState<RecommendationItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [stats, setStats] = React.useState<RecommendationStats | null>(null);

  const [category, setCategory] = React.useState<CategoryKey>("");
  const [search, setSearch] = React.useState("");
  const [minScore, setMinScore] = React.useState("");
  const [offset, setOffset] = React.useState(0);
  const limit = 12;

  const [loading, setLoading] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (category) params.set("category", category);
      if (search.trim()) params.set("q", search.trim());
      if (minScore) params.set("minScore", minScore);

      const [listData, statsData] = await Promise.all([
        apiRequest<{ items: RecommendationItem[]; total: number }>(
          `/recommendations?${params.toString()}`
        ),
        apiRequest<RecommendationStats>("/recommendations/stats"),
      ]);
      setItems(listData.items);
      setTotal(listData.total);
      setStats(statsData);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load recommendations."
      );
    } finally {
      setLoading(false);
    }
  }, [user, category, search, minScore, offset]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = async () => {
    if (!user) return;
    setRefreshing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ generated: number; updated: number }>(
        "/recommendations/refresh",
        { method: "POST" }
      );
      setNotice(
        `Recommendations refreshed: ${res.generated} new, ${res.updated} updated.`
      );
      setOffset(0);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to refresh recommendations."
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleSave = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/recommendations/${id}/save`, { method: "POST" });
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isSaved: true } : item))
      );
      setNotice("Saved recommendation to your shortlist.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/recommendations/${id}/dismiss`, { method: "POST" });
      setItems((prev) => prev.filter((item) => item.id !== id));
      setTotal((t) => Math.max(0, t - 1));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to dismiss.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAutoApply = async (rec: RecommendationItem) => {
    setBusyId(rec.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        status: string;
        submitted: boolean;
        reason: string;
      }>("/applications/auto-apply", {
        method: "POST",
        body: JSON.stringify({ jobId: rec.jobId }),
      });
      setNotice(`${rec.job.company.name}: ${res.reason}`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Auto-apply failed for this job."
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Job Recommendations"
        description="Personalized opportunities ranked by required skills (30%), experience (20%), title (15%), location/mode (10%), salary (10%), preferred skills (10%), and activity (5%)."
        actions={
          user ? (
            <Button
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              {refreshing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Refreshing...
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  Refresh Recommendations
                </>
              )}
            </Button>
          ) : (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          )
        }
      />

      {notice ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {!authLoading && !user ? (
        <EmptyState
          icon={Sparkles}
          title="Sign in to view personalized recommendations"
          description="Sign in to generate AI-ranked recommendations from your skills, resume, and discovered jobs."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {stats ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                title="Active Matches"
                value={String(stats.active)}
                helper={`${stats.byCategory.EXCELLENT_OPPORTUNITY ?? 0} excellent (85%+)`}
                icon={Sparkles}
              />
              <StatCard
                title="Saved Roles"
                value={String(stats.saved)}
                helper={`${stats.dismissed} dismissed`}
                icon={Bookmark}
              />
              <StatCard
                title="Viewed / Clicked"
                value={String(stats.clicked)}
                helper="Tracked engagement"
                icon={TrendingUp}
              />
              <StatCard
                title="Applied Conversions"
                value={String(stats.appliedConversions)}
                helper="Moved to Applications"
                icon={Briefcase}
              />
            </div>
          ) : null}

          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => {
                      setCategory(cat.key);
                      setOffset(0);
                    }}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                      category === cat.key
                        ? "border-primary bg-primary/15 text-foreground"
                        : "bg-muted/30 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="relative sm:col-span-2">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setOffset(0);
                    }}
                    placeholder="Filter recommendations by role, company, or location..."
                    className="pl-8"
                  />
                </div>
                <select
                  aria-label="Minimum score"
                  value={minScore}
                  onChange={(e) => {
                    setMinScore(e.target.value);
                    setOffset(0);
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">All Scores</option>
                  <option value="85">85%+ (Excellent)</option>
                  <option value="70">70%+ (Good)</option>
                  <option value="50">50%+ (Moderate)</option>
                </select>
              </div>
            </CardContent>
          </Card>

          {loading ? (
            <Card>
              <CardContent className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Ranking recommendations from PostgreSQL...
              </CardContent>
            </Card>
          ) : items.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No active recommendations match these filters"
              description="Run a Job Sync on /jobs or click Refresh Recommendations above."
              action={
                <Button size="sm" onClick={() => void handleRefresh()}>
                  <RefreshCw className="h-4 w-4" />
                  Refresh Recommendations
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4">
              {items.map((rec) => (
                <Card
                  key={rec.id}
                  className="transition-all hover:border-primary/40"
                >
                  <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          {rec.job.title}
                        </h3>
                        <Badge
                          variant={
                            rec.score >= 85
                              ? "success"
                              : rec.score >= 70
                              ? "default"
                              : "secondary"
                          }
                        >
                          {rec.score}% match
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {rec.category.replace(/_/g, " ")}
                        </Badge>
                        <Badge variant="secondary" className="text-[10px]">
                          {rec.job.source}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {rec.job.company.name}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {rec.job.location} ({rec.job.workMode})
                        </span>
                        <span>
                          Salary: {rec.job.salaryDisplay ?? "Not disclosed"}
                        </span>
                        <span>
                          Exp: {rec.job.experienceRequired ?? "1.5+ years"}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground">
                        {rec.explanation}
                      </p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {rec.matchedSkills.slice(0, 6).map((skill) => (
                          <Badge
                            key={skill}
                            variant="success"
                            className="text-[10px]"
                          >
                            {skill}
                          </Badge>
                        ))}
                        {rec.missingSkills.slice(0, 4).map((skill) => (
                          <Badge
                            key={skill}
                            variant="outline"
                            className="border-amber-500/40 text-[10px] text-amber-500"
                          >
                            Missing: {skill}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={rec.isSaved ? "default" : "outline"}
                        disabled={busyId === rec.id}
                        onClick={() => void handleSave(rec.id)}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        {rec.isSaved ? "Saved" : "Save"}
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === rec.id}
                        onClick={() => void handleAutoApply(rec)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Apply
                      </Button>

                      {rec.job.sourceUrl ? (
                        <Button size="sm" variant="ghost" asChild>
                          <a
                            href={rec.job.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() =>
                              void apiRequest(`/recommendations/${rec.id}`).catch(
                                () => undefined
                              )
                            }
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label="Dismiss recommendation"
                        disabled={busyId === rec.id}
                        onClick={() => void handleDismiss(rec.id)}
                      >
                        <X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {total > limit ? (
            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              <span>
                Showing {offset + 1}–{Math.min(offset + limit, total)} of{" "}
                {total}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={offset === 0}
                  onClick={() => setOffset((o) => Math.max(0, o - limit))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={offset + limit >= total}
                  onClick={() => setOffset((o) => o + limit)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
