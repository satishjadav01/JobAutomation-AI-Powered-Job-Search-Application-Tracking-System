"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  ALL_APPLICATION_STATUSES,
  APPLICATION_STATUS_META,
  ApplicationStatusBadge,
  type BackendApplicationStatus,
} from "@/components/applications/application-status-badge";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiRequest } from "@/lib/api-client";

interface AnswerItem {
  id: string;
  question: string;
  answer: string;
}

interface ApplicationLogItem {
  id: string;
  category: string;
  title: string;
  description: string;
  status: string;
  createdAt: string;
}

interface ApplicationDetail {
  id: string;
  companyName?: string | null;
  jobTitle?: string | null;
  jobUrl?: string | null;
  recruiterEmail?: string | null;
  outreachSubject?: string | null;
  outreachBody?: string | null;
  status: BackendApplicationStatus;
  employerResponse?: string | null;
  coverLetter?: string | null;
  screeningAnswers?: AnswerItem[] | null;
  submissionChannel?: string | null;
  submissionConfirmed: boolean;
  submissionConfirmedAt?: string | null;
  approvedByUser: boolean;
  failureReason?: string | null;
  notes?: string | null;
  appliedAt: string;
  job: {
    id: string;
    title: string;
    location: string;
    workMode: string;
    salaryDisplay?: string | null;
    sourceUrl?: string | null;
    recruiterEmail?: string | null;
    company: { name: string };
  };
  resume?: { id: string; title: string; fileName: string } | null;
  logs: ApplicationLogItem[];
}

interface ResumeChoice {
  id: string;
  title: string;
  fileName: string;
  fileType: string;
  isPrimary: boolean;
}

export function ApplicationDetailView({ id }: { id: string }) {
  const { user, isLoading: authLoading } = useAuth();
  const [app, setApp] = React.useState<ApplicationDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [coverLetter, setCoverLetter] = React.useState("");
  const [answers, setAnswers] = React.useState<AnswerItem[]>([]);
  const [notes, setNotes] = React.useState("");
  const [status, setStatus] =
    React.useState<BackendApplicationStatus>("PENDING_APPROVAL");

  const [resumes, setResumes] = React.useState<ResumeChoice[]>([]);
  const [selectedResumeId, setSelectedResumeId] = React.useState("");
  const [recruiterEmail, setRecruiterEmail] = React.useState("");
  const [outreachSubject, setOutreachSubject] = React.useState("");
  const [outreachBody, setOutreachBody] = React.useState("");
  const [draftingEmail, setDraftingEmail] = React.useState(false);
  const [sendingEmail, setSendingEmail] = React.useState(false);

  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [data, resumeList] = await Promise.all([
        apiRequest<ApplicationDetail>(`/applications/${id}`),
        apiRequest<ResumeChoice[]>("/profile/resumes").catch(() => []),
      ]);
      setApp(data);
      setResumes(resumeList);
      setCoverLetter(data.coverLetter ?? "");
      setAnswers(
        Array.isArray(data.screeningAnswers) ? data.screeningAnswers : []
      );
      setNotes(data.notes ?? "");
      setStatus(data.status);
      setRecruiterEmail(
        data.recruiterEmail ?? data.job.recruiterEmail ?? ""
      );
      setOutreachSubject(data.outreachSubject ?? "");
      setOutreachBody(data.outreachBody ?? "");
      const defaultResumeId =
        data.resume?.id ??
        resumeList.find((r) => r.isPrimary)?.id ??
        resumeList[0]?.id ??
        "";
      setSelectedResumeId(defaultResumeId);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load application details."
      );
    } finally {
      setLoading(false);
    }
  }, [user, id]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setBanner(null);
    try {
      await apiRequest(`/applications/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          resumeId: selectedResumeId || null,
          recruiterEmail: recruiterEmail.trim() || null,
          outreachSubject: outreachSubject.trim() || null,
          outreachBody: outreachBody.trim() || null,
          coverLetter: coverLetter || null,
          screeningAnswers: answers,
          notes: notes || null,
          ...(status !== "APPLIED" || app?.submissionConfirmed
            ? { status }
            : {}),
        }),
      });
      setBanner("Saved changes and updated application log.");
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save changes."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/applications/${id}/approve`, { method: "POST" });
      setBanner("Manual approval recorded. Application is Ready to Apply.");
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to approve application."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitChannel = async (
    channel: "AUTHORIZED_API" | "PERMITTED_BROWSER" | "MANUAL_CONFIRMATION"
  ) => {
    setSubmitting(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiRequest<{
        submitted: boolean;
        launchUrl?: string;
        message: string;
      }>(`/applications/${id}/submit`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          confirmManualApproval: true,
          confirmed: channel === "MANUAL_CONFIRMATION",
        }),
      });
      if (res.launchUrl && typeof window !== "undefined") {
        window.open(res.launchUrl, "_blank", "noopener,noreferrer");
      }
      setBanner(res.message);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Submission step failed."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDraftOutreach = async () => {
    setDraftingEmail(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await apiRequest<ApplicationDetail>(
        `/applications/${id}/draft-email`,
        { method: "POST" }
      );
      setOutreachSubject(updated.outreachSubject ?? "");
      setOutreachBody(updated.outreachBody ?? "");
      if (updated.recruiterEmail && !recruiterEmail) {
        setRecruiterEmail(updated.recruiterEmail);
      }
      setBanner("Generated tailored recruiter email subject & pitch.");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to generate recruiter email."
      );
    } finally {
      setDraftingEmail(false);
    }
  };

  const handleSendWithResume = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingEmail(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiRequest<{
        sent: boolean;
        attachedResume: string | null;
      }>(`/applications/${id}/send-email`, {
        method: "POST",
        body: JSON.stringify({
          recruiterEmail: recruiterEmail.trim(),
          subject: outreachSubject.trim(),
          body: outreachBody.trim(),
          resumeId: selectedResumeId || undefined,
        }),
      });
      setBanner(
        `Sent recruiter email to ${recruiterEmail.trim()}${res.attachedResume ? ` with ${res.attachedResume} attached` : ""} and marked as Applied.`
      );
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to send recruiter email."
      );
    } finally {
      setSendingEmail(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <EmptyState
        icon={Send}
        title="Sign in to view application details"
        description="Sign in to review cover letters, grant manual approval, and confirm submissions."
        action={
          <Button size="sm" asChild>
            <Link href="/login">Sign In</Link>
          </Button>
        }
      />
    );
  }

  if (loading || !app) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12 text-sm text-muted-foreground">
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading application details...
            </>
          ) : (
            error ?? "Application not found."
          )}
        </CardContent>
      </Card>
    );
  }

  const company = app.companyName ?? app.job.company.name;
  const title = app.jobTitle ?? app.job.title;
  const url = app.jobUrl ?? app.job.sourceUrl;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/applications">
            <ArrowLeft className="h-4 w-4" />
            Back to Applications
          </Link>
        </Button>
      </div>

      <PageHeader
        title={`${title} — ${company}`}
        description={`${app.job.location} (${app.job.workMode})${app.job.salaryDisplay ? ` · ${app.job.salaryDisplay}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ApplicationStatusBadge status={app.status} />
            {url ? (
              <Button variant="outline" size="sm" asChild>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  Job URL
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : null}
          </div>
        }
      />

      {banner ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{banner}</span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {app.failureReason ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Submission Halted / Failed</p>
            <p>{app.failureReason}</p>
          </div>
        </div>
      ) : null}

      {/* Manual Approval & Submission Controls */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Approval & Submission Workflow
              </CardTitle>
              <CardDescription>
                Review materials below, approve manually, and confirm submission
                through an authorized API or permitted browser flow.
              </CardDescription>
            </div>
            <Badge variant={app.submissionConfirmed ? "success" : "warning"}>
              {app.submissionConfirmed
                ? "Submission Confirmed"
                : "Submission Unconfirmed"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2.5">
          {!app.approvedByUser && !app.submissionConfirmed ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => void handleApprove()}
            >
              <ShieldCheck className="h-4 w-4" />
              Grant Manual Approval
            </Button>
          ) : null}

          {!app.submissionConfirmed ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitChannel("PERMITTED_BROWSER")}
              >
                <ExternalLink className="h-4 w-4" />
                Open Permitted Browser Flow
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitChannel("AUTHORIZED_API")}
              >
                <Send className="h-4 w-4" />
                Attempt Authorized API Submit
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitChannel("MANUAL_CONFIRMATION")}
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirm Submitted (Mark Applied)
              </Button>
            </>
          ) : (
            <p className="text-xs text-emerald-500">
              Confirmed on{" "}
              {app.submissionConfirmedAt
                ? new Date(app.submissionConfirmedAt).toLocaleString()
                : new Date(app.appliedAt).toLocaleString()}{" "}
              via {app.submissionChannel ?? "Manual Confirmation"}.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Manual Recruiter Email & Resume Attachment Outreach */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-primary" />
                Direct Recruiter Email (With Attached Resume)
              </CardTitle>
              <CardDescription>
                Enter an HR or recruiter email address to send a tailored pitch with your stored PDF/DOCX resume attached via connected Gmail.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={draftingEmail}
              onClick={() => void handleDraftOutreach()}
            >
              {draftingEmail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {outreachSubject ? "Regenerate HR Email" : "Generate HR Email"}
            </Button>
          </div>
        </CardHeader>
        <form onSubmit={(e) => void handleSendWithResume(e)}>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="recruiter-email-input">
                  Recruiter / HR Email
                </Label>
                <Input
                  id="recruiter-email-input"
                  type="email"
                  required
                  placeholder="hr@company.com"
                  value={recruiterEmail}
                  onChange={(e) => setRecruiterEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="outreach-resume-select">
                    Resume Attachment
                  </Label>
                  {selectedResumeId ? (
                    <a
                      href={`/api/resumes/${selectedResumeId}/download`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                      <Download className="h-3 w-3" />
                      Download stored file
                    </a>
                  ) : null}
                </div>
                <select
                  id="outreach-resume-select"
                  value={selectedResumeId}
                  onChange={(e) => setSelectedResumeId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                >
                  {resumes.length === 0 ? (
                    <option value="">No uploaded resumes yet</option>
                  ) : (
                    resumes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.fileName}
                        {r.isPrimary ? " (Primary)" : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="outreach-subject-input">Email Subject</Label>
              <Input
                id="outreach-subject-input"
                required
                placeholder={`Application for ${title} — ${user?.fullName ?? "Candidate"}`}
                value={outreachSubject}
                onChange={(e) => setOutreachSubject(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="outreach-body-input">Recruiter Email Body</Label>
              <textarea
                id="outreach-body-input"
                rows={7}
                required
                placeholder="Click 'Generate HR Email' or write a personalized message to the hiring team..."
                value={outreachBody}
                onChange={(e) => setOutreachBody(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed"
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Paperclip className="h-3.5 w-3.5" />
              {selectedResumeId
                ? `Will attach ${resumes.find((r) => r.id === selectedResumeId)?.fileName ?? app.resume?.fileName ?? "resume"}`
                : "Upload a PDF/DOCX on /resume to attach it"}
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={
                sendingEmail ||
                !recruiterEmail.trim() ||
                !outreachSubject.trim() ||
                !outreachBody.trim()
              }
            >
              {sendingEmail ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Sending Email...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send Email with Resume & Mark Applied
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Editable Cover Letter, Form Answers & Status */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">
              Customized Cover Letter & Form Answers
            </CardTitle>
            <CardDescription>
              Edit materials or update tracking stage after employer replies.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="app-status-select">Application Status</Label>
                <select
                  id="app-status-select"
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as BackendApplicationStatus)
                  }
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {ALL_APPLICATION_STATUSES.map((st) => (
                    <option
                      key={st}
                      value={st}
                      disabled={st === "APPLIED" && !app.submissionConfirmed}
                    >
                      {APPLICATION_STATUS_META[st].label}
                      {st === "APPLIED" && !app.submissionConfirmed
                        ? " (Confirm submission above)"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Attached Resume</Label>
                <div className="flex h-9 items-center rounded-md border bg-muted/20 px-3 font-mono text-xs text-muted-foreground">
                  {app.resume?.fileName ?? "No resume attached"}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="detail-cover-letter">Cover Letter</Label>
              <textarea
                id="detail-cover-letter"
                rows={8}
                value={coverLetter}
                onChange={(e) => setCoverLetter(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            {answers.length > 0 ? (
              <div className="space-y-3">
                <Label>Prepared Application Form Answers</Label>
                {answers.map((qa, idx) => (
                  <div
                    key={qa.id}
                    className="space-y-1.5 rounded-lg border bg-muted/20 p-3"
                  >
                    <p className="text-xs font-medium text-foreground">
                      {idx + 1}. {qa.question}
                    </p>
                    <textarea
                      rows={3}
                      value={qa.answer}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAnswers((prev) =>
                          prev.map((item) =>
                            item.id === qa.id ? { ...item, answer: val } : item
                          )
                        );
                      }}
                      className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs leading-relaxed"
                    />
                  </div>
                ))}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="detail-notes">Notes</Label>
              <textarea
                id="detail-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Recruiter contact, interview notes, follow-up date..."
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
              />
            </div>
          </CardContent>
          <CardFooter className="border-t pt-4">
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Edits
            </Button>
          </CardFooter>
        </Card>

        {/* Activity Logs Timeline */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">
              Application Activity Logs
            </CardTitle>
            <CardDescription>
              Full audit trail for preparation, approvals, submission attempts,
              and status updates.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {app.logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No activity logs recorded yet.
              </p>
            ) : (
              <ol className="relative ml-3 space-y-5 border-l border-border pl-6">
                {app.logs.map((log) => (
                  <li key={log.id} className="relative">
                    <span className="absolute -left-[33px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border bg-background">
                      <Clock className="h-3 w-3 text-primary" />
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-foreground">
                        {log.title}
                      </p>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {log.description}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
