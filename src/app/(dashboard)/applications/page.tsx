"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  LogIn,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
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

interface ApplicationRecord {
  id: string;
  status: "DRAFT" | "PENDING" | "INTERVIEW" | "SUCCESSFUL" | "REJECTED";
  employerResponse?: string | null;
  appliedAt: string;
  job: { id: string; title: string; company: { name: string } };
  resume?: { id: string; title: string; fileName: string } | null;
}

interface JobOption {
  id: string;
  title: string;
  company: { name: string };
}

export default function ApplicationsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const [applications, setApplications] = React.useState<ApplicationRecord[]>([]);
  const [jobs, setJobs] = React.useState<JobOption[]>([]);
  const [showCreate, setShowCreate] = React.useState(false);
  const [selectedJobId, setSelectedJobId] = React.useState("");
  const [status, setStatus] = React.useState<
    "PENDING" | "INTERVIEW" | "SUCCESSFUL" | "REJECTED"
  >("PENDING");
  const [employerResponse, setEmployerResponse] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!user) return;
    try {
      const [appsRes, jobsRes] = await Promise.all([
        apiRequest<{ items: ApplicationRecord[] }>("/applications"),
        apiRequest<{ items: JobOption[] }>("/jobs"),
      ]);
      setApplications(appsRes.items);
      setJobs(jobsRes.items);
      if (jobsRes.items.length > 0 && !selectedJobId) {
        setSelectedJobId(jobsRes.items[0].id);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load applications."
      );
    }
  }, [user, selectedJobId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJobId) return;
    setError(null);
    try {
      await apiRequest("/applications", {
        method: "POST",
        body: JSON.stringify({
          jobId: selectedJobId,
          status,
          employerResponse: employerResponse || undefined,
        }),
      });
      setEmployerResponse("");
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to log application."
      );
    }
  };

  const updateStatus = async (
    id: string,
    nextStatus: ApplicationRecord["status"]
  ) => {
    try {
      await apiRequest(`/applications/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: nextStatus } : a))
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to update application."
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/applications/${id}`, { method: "DELETE" });
      setApplications((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to delete application."
      );
    }
  };

  const pendingCount = applications.filter((a) => a.status === "PENDING").length;
  const interviewCount = applications.filter(
    (a) => a.status === "INTERVIEW"
  ).length;
  const offerCount = applications.filter(
    (a) => a.status === "SUCCESSFUL"
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        description="Track active submissions, interview stages, and follow-up milestones in PostgreSQL."
        actions={
          user ? (
            <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4" />
              {showCreate ? "Close Form" : "Log Application"}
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

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total Logged"
          value={String(applications.length)}
          helper="Stored in PostgreSQL"
          icon={Send}
        />
        <StatCard
          title="Pending"
          value={String(pendingCount)}
          helper="Awaiting recruiter review"
          icon={Clock}
        />
        <StatCard
          title="Interviews"
          value={String(interviewCount)}
          helper="Active interview loops"
          icon={Sparkles}
        />
        <StatCard
          title="Successful"
          value={String(offerCount)}
          helper="Offers received"
          icon={CheckCircle2}
        />
      </div>

      {showCreate && user ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Log New Application</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreate}
              className="grid gap-4 sm:grid-cols-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="app-job">Target Job</Label>
                <select
                  id="app-job"
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title} — {j.company.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-status">Stage</Label>
                <select
                  id="app-status"
                  value={status}
                  onChange={(e) =>
                    setStatus(
                      e.target.value as
                        | "PENDING"
                        | "INTERVIEW"
                        | "SUCCESSFUL"
                        | "REJECTED"
                    )
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="PENDING">Pending</option>
                  <option value="INTERVIEW">Interview</option>
                  <option value="SUCCESSFUL">Successful</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="app-response">Employer Response</Label>
                <Input
                  id="app-response"
                  value={employerResponse}
                  onChange={(e) => setEmployerResponse(e.target.value)}
                  placeholder="Recruiter screen scheduled"
                />
              </div>
              <div className="sm:col-span-3">
                <Button type="submit" size="sm" disabled={!selectedJobId}>
                  Save Application
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Application Pipeline</CardTitle>
            <Badge variant="outline">{applications.length} items</Badge>
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          {!authLoading && !user ? (
            <div className="p-6">
              <EmptyState
                icon={Send}
                title="Sign in to track applications"
                description="Sign in to log applications, update interview stages, and view employer responses."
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
                  <TableHead className="pl-6">Position</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Resume Version</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Employer Response</TableHead>
                  <TableHead className="pr-6 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {applications.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="p-6">
                      <EmptyState
                        icon={Send}
                        title="No applications tracked yet"
                        description="Click Log Application above to record an application against one of your saved jobs."
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  applications.map((app) => (
                    <TableRow key={app.id}>
                      <TableCell className="pl-6 font-medium text-foreground">
                        {app.job.title}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {app.job.company.name}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {app.resume?.fileName ?? "Default"}
                      </TableCell>
                      <TableCell>
                        <select
                          aria-label={`Stage for ${app.job.title}`}
                          value={app.status}
                          onChange={(e) =>
                            void updateStatus(
                              app.id,
                              e.target.value as ApplicationRecord["status"]
                            )
                          }
                          className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="DRAFT">Draft</option>
                          <option value="PENDING">Pending</option>
                          <option value="INTERVIEW">Interview</option>
                          <option value="SUCCESSFUL">Successful</option>
                          <option value="REJECTED">Rejected</option>
                        </select>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {app.employerResponse ?? "Awaiting reply"}
                      </TableCell>
                      <TableCell className="pr-6 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Delete application"
                          onClick={() => void handleDelete(app.id)}
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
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
