"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bookmark,
  Briefcase,
  LogIn,
  MapPin,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface JobRecord {
  id: string;
  title: string;
  location: string;
  workMode: "REMOTE" | "HYBRID" | "ONSITE";
  salaryDisplay?: string | null;
  source: string;
  status: "NEW" | "SHORTLISTED" | "APPLIED" | "ARCHIVED";
  isSaved: boolean;
  postedAt: string;
  company: { name: string };
  jobMatches: { matchScore: number }[];
}

export default function JobsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const [jobs, setJobs] = React.useState<JobRecord[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [workMode, setWorkMode] = React.useState<string>("ALL");
  const [showCreate, setShowCreate] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [title, setTitle] = React.useState("");
  const [companyName, setCompanyName] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [newWorkMode, setNewWorkMode] = React.useState<
    "REMOTE" | "HYBRID" | "ONSITE"
  >("REMOTE");
  const [salaryDisplay, setSalaryDisplay] = React.useState("");
  const [matchScore, setMatchScore] = React.useState("90");

  const loadJobs = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (workMode !== "ALL") params.set("workMode", workMode);
      const data = await apiRequest<{ items: JobRecord[] }>(
        `/jobs?${params.toString()}`
      );
      setJobs(data.items);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load jobs."
      );
    } finally {
      setLoading(false);
    }
  }, [user, search, workMode]);

  React.useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title,
          companyName,
          location,
          workMode: newWorkMode,
          salaryDisplay: salaryDisplay || undefined,
          matchScore: matchScore !== "" ? Number(matchScore) : undefined,
        }),
      });
      setTitle("");
      setCompanyName("");
      setLocation("");
      setSalaryDisplay("");
      setShowCreate(false);
      await loadJobs();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create job."
      );
    }
  };

  const toggleSave = async (job: JobRecord) => {
    try {
      await apiRequest(`/jobs/${job.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isSaved: !job.isSaved }),
      });
      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, isSaved: !j.isSaved } : j))
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update job."
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/jobs/${id}`, { method: "DELETE" });
      setJobs((prev) => prev.filter((j) => j.id !== id));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete job."
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Manage target openings, match scores, and saved roles in PostgreSQL."
        actions={
          user ? (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4" />
              {showCreate ? "Close Form" : "Add Job"}
            </Button>
          ) : (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In to Manage Jobs
              </Link>
            </Button>
          )
        }
      />

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {showCreate && user ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add Job Opening</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="job-title">Job Title</Label>
                <Input
                  id="job-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Senior Full-Stack Engineer"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-company">Company</Label>
                <Input
                  id="job-company"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Linear"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-location">Location</Label>
                <Input
                  id="job-location"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="San Francisco, CA"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-mode">Work Mode</Label>
                <select
                  id="job-mode"
                  value={newWorkMode}
                  onChange={(e) =>
                    setNewWorkMode(
                      e.target.value as "REMOTE" | "HYBRID" | "ONSITE"
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="REMOTE">Remote</option>
                  <option value="HYBRID">Hybrid</option>
                  <option value="ONSITE">Onsite</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-salary">Compensation</Label>
                <Input
                  id="job-salary"
                  value={salaryDisplay}
                  onChange={(e) => setSalaryDisplay(e.target.value)}
                  placeholder="$180k – $220k"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-match">Match Score (%)</Label>
                <Input
                  id="job-match"
                  type="number"
                  min={0}
                  max={100}
                  value={matchScore}
                  onChange={(e) => setMatchScore(e.target.value)}
                />
              </div>
              <div className="flex items-end sm:col-span-2 lg:col-span-3">
                <Button type="submit" size="sm">
                  Save Job to Database
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Saved Roles</CardTitle>
            <Badge variant="secondary">{jobs.length} total</Badge>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
              {(["ALL", "REMOTE", "HYBRID", "ONSITE"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setWorkMode(mode)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    workMode === mode
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {mode === "ALL" ? "All" : mode[0] + mode.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by title or company..."
                aria-label="Filter saved jobs"
                className="pl-8"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="px-0 pb-2">
          {!authLoading && !user ? (
            <div className="p-6">
              <EmptyState
                icon={Briefcase}
                title="Sign in to view your jobs"
                description="Create an account or sign in with the seeded demo user to create, bookmark, and manage jobs in PostgreSQL."
                action={
                  <Button size="sm" asChild>
                    <Link href="/login">Sign In</Link>
                  </Button>
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Role & Company</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Compensation</TableHead>
                  <TableHead>Match</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-6 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="p-6">
                      <EmptyState
                        icon={Briefcase}
                        title={loading ? "Loading jobs..." : "No jobs found"}
                        description="Add a new job opening to store it in PostgreSQL."
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  jobs.map((job) => (
                    <TableRow key={job.id}>
                      <TableCell className="pl-6">
                        <div className="space-y-0.5">
                          <p className="font-medium text-foreground">
                            {job.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {job.company.name} · {job.source}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          <span>{job.location}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {job.workMode}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {job.salaryDisplay ?? "—"}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {job.jobMatches[0]?.matchScore ?? "—"}%
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{job.status}</Badge>
                      </TableCell>
                      <TableCell className="pr-6 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Toggle bookmark"
                            onClick={() => void toggleSave(job)}
                            className={cn(
                              "h-8 w-8",
                              job.isSaved
                                ? "text-primary"
                                : "text-muted-foreground"
                            )}
                          >
                            <Bookmark
                              className={cn(
                                "h-4 w-4",
                                job.isSaved && "fill-current"
                              )}
                            />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Delete job"
                            onClick={() => void handleDelete(job.id)}
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
