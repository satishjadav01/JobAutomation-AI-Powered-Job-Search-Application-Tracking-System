"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CheckCircle2,
  Cpu,
  FileText,
  Loader2,
  LogIn,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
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
import { ApiError, apiRequest, apiUpload } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface CommonAnswer {
  id: string;
  question: string;
  answer: string;
}

interface JobMatchRecord {
  id: string;
  jobId: string;
  resumeId?: string | null;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  coverLetter?: string | null;
  commonAnswers?: CommonAnswer[] | null;
  notes?: string | null;
  analysisMode?: string | null;
  job: {
    id: string;
    title: string;
    location: string;
    workMode: string;
    salaryDisplay?: string | null;
    experienceRequired?: string | null;
    company: { name: string };
    applications?: { id: string; status: string }[];
  };
}

interface ResumeRecord {
  id: string;
  title: string;
  fileName: string;
  fileType: string;
  summary?: string | null;
  extractedSkills: string[];
  experienceYears?: number | null;
  experienceLabel?: string | null;
  analysisMode?: string | null;
  isPrimary: boolean;
  createdAt: string;
  jobMatches: JobMatchRecord[];
}

interface AiProviderStatus {
  available: boolean;
  provider: string;
  model: string;
  reason?: string;
}

export function ResumeAnalyzerView() {
  const { user, isLoading: authLoading } = useAuth();

  const [resumes, setResumes] = React.useState<ResumeRecord[]>([]);
  const [selectedResumeId, setSelectedResumeId] = React.useState<string | null>(
    null
  );
  const [aiProvider, setAiProvider] = React.useState<AiProviderStatus | null>(
    null
  );

  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [isPrimary, setIsPrimary] = React.useState(true);

  const [loading, setLoading] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [matching, setMatching] = React.useState(false);
  const [generatingJobId, setGeneratingJobId] = React.useState<string | null>(
    null
  );
  const [savingEdits, setSavingEdits] = React.useState(false);
  const [submittingApp, setSubmittingApp] = React.useState(false);

  const [activeMatchId, setActiveMatchId] = React.useState<string | null>(null);
  const [draftCoverLetter, setDraftCoverLetter] = React.useState("");
  const [draftAnswers, setDraftAnswers] = React.useState<CommonAnswer[]>([]);

  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadResumes = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{
        aiProvider: AiProviderStatus;
        items: ResumeRecord[];
      }>("/resumes");
      setAiProvider(data.aiProvider);
      setResumes(data.items);
      if (data.items.length > 0) {
        setSelectedResumeId((prev) =>
          prev && data.items.some((r) => r.id === prev)
            ? prev
            : data.items[0].id
        );
      } else {
        setSelectedResumeId(null);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load resumes."
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  React.useEffect(() => {
    void loadResumes();
  }, [loadResumes]);

  const activeResume = React.useMemo(
    () => resumes.find((r) => r.id === selectedResumeId) ?? resumes[0] ?? null,
    [resumes, selectedResumeId]
  );

  const activeMatch = React.useMemo(
    () =>
      activeResume?.jobMatches.find((m) => m.id === activeMatchId) ?? null,
    [activeResume, activeMatchId]
  );

  React.useEffect(() => {
    if (!activeMatch) {
      setDraftCoverLetter("");
      setDraftAnswers([]);
      return;
    }
    setDraftCoverLetter(activeMatch.coverLetter ?? "");
    setDraftAnswers(
      Array.isArray(activeMatch.commonAnswers)
        ? activeMatch.commonAnswers
        : []
    );
  }, [activeMatch]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    setBanner(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (title.trim()) formData.append("title", title.trim());
      formData.append("isPrimary", String(isPrimary));

      const res = await apiUpload<{
        resume: ResumeRecord;
        matches: JobMatchRecord[];
        aiProvider: AiProviderStatus;
      }>("/resumes/upload", formData);

      setAiProvider(res.aiProvider);
      setFile(null);
      setTitle("");
      setBanner(
        `Analyzed "${res.resume.title}": extracted ${res.resume.extractedSkills.length} skills, ${res.resume.experienceLabel ?? "1.5+ yrs"}, and matched against ${res.matches.length} jobs.`
      );
      await loadResumes();
      setSelectedResumeId(res.resume.id);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Resume upload failed."
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRematch = async () => {
    if (!activeResume) return;
    setMatching(true);
    setError(null);
    try {
      const res = await apiRequest<{
        matches: JobMatchRecord[];
      }>(`/resumes/${activeResume.id}/match`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setBanner(
        `Matched "${activeResume.title}" against ${res.matches.length} jobs in PostgreSQL.`
      );
      await loadResumes();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to match jobs."
      );
    } finally {
      setMatching(false);
    }
  };

  const handleGenerateMaterials = async (jobId: string) => {
    if (!activeResume) return;
    setGeneratingJobId(jobId);
    setError(null);
    try {
      const res = await apiRequest<{
        match: JobMatchRecord;
      }>(`/resumes/${activeResume.id}/generate-materials`, {
        method: "POST",
        body: JSON.stringify({ jobId }),
      });
      await loadResumes();
      setActiveMatchId(res.match.id);
      setBanner(
        `Generated editable cover letter & application answers for ${res.match.job.title}.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to generate cover letter and Q&A."
      );
    } finally {
      setGeneratingJobId(null);
    }
  };

  const handleSaveEdits = async () => {
    if (!activeMatch) return;
    setSavingEdits(true);
    setError(null);
    try {
      await apiRequest(`/resumes/matches/${activeMatch.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          coverLetter: draftCoverLetter,
          commonAnswers: draftAnswers,
        }),
      });
      setBanner("Saved your edited cover letter and answers to PostgreSQL.");
      await loadResumes();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save edits."
      );
    } finally {
      setSavingEdits(false);
    }
  };

  const handleSubmitApplication = async () => {
    if (!activeMatch || !activeResume) return;
    setSubmittingApp(true);
    setError(null);
    try {
      await apiRequest(`/resumes/matches/${activeMatch.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          coverLetter: draftCoverLetter,
          commonAnswers: draftAnswers,
        }),
      });

      await apiRequest("/applications/prepare", {
        method: "POST",
        body: JSON.stringify({
          jobId: activeMatch.job.id,
          resumeId: activeResume.id,
          requestedStatus: "READY_TO_APPLY",
          employerResponse: "Prepared with tailored cover letter & Q&A — ready to submit",
          coverLetter: draftCoverLetter,
          screeningAnswers: draftAnswers,
        }),
      });

      setBanner(
        `Prepared application for ${activeMatch.job.title} at ${activeMatch.job.company.name} (Ready to Apply). Visit Applications to submit & confirm.`
      );
      await loadResumes();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to submit application."
      );
    } finally {
      setSubmittingApp(false);
    }
  };

  const handleDeleteResume = async (id: string) => {
    try {
      await apiRequest(`/resumes/${id}`, { method: "DELETE" });
      await loadResumes();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete resume."
      );
    }
  };

  const topMatchScore = activeResume?.jobMatches[0]?.matchScore ?? 0;
  const aggregatedMissingSkills = React.useMemo(() => {
    if (!activeResume) return [];
    const counts = new Map<string, number>();
    for (const m of activeResume.jobMatches.slice(0, 5)) {
      for (const s of m.missingSkills) {
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([skill]) => skill);
  }, [activeResume]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Resume Analyzer & Job Matching"
        description="Upload PDF or DOCX resumes to extract skills, estimate experience, match against PostgreSQL jobs, and generate editable cover letters & Q&A."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : activeResume ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleRematch()}
              disabled={matching}
            >
              {matching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Matching...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Match Against All Jobs
                </>
              )}
            </Button>
          ) : null
        }
      />

      {banner ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {banner}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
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
          icon={FileText}
          title="Sign in to analyze resumes"
          description="Upload PDF or DOCX resumes, inspect extracted skills and job match percentages, and customize cover letters before applying."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* AI Status & Upload Form */}
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-base">
                  Upload PDF or DOCX Resume
                </CardTitle>
                <CardDescription>
                  Text extraction and AI analysis run strictly on the backend;
                  no AI API keys are exposed in browser code.
                </CardDescription>
              </div>
              {aiProvider ? (
                <Badge
                  variant={aiProvider.available ? "success" : "secondary"}
                  className="w-fit gap-1.5"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {aiProvider.available
                    ? `${aiProvider.provider} (${aiProvider.model})`
                    : "Deterministic NLP Fallback (Configure backend AI key for LLM)"}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleUpload}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
              >
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="resume-file">Resume File (.pdf or .docx)</Label>
                  <Input
                    id="resume-file"
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="resume-title">Profile Label (optional)</Label>
                  <Input
                    id="resume-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="MERN Stack Developer"
                  />
                </div>
                <div className="flex flex-col justify-end gap-2">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={isPrimary}
                      onChange={(e) => setIsPrimary(e.target.checked)}
                      className="rounded border-input"
                    />
                    Set as primary resume
                  </label>
                  <Button type="submit" disabled={!file || uploading}>
                    {uploading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Analyzing...
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        Upload & Analyze
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Resume Selector */}
          {resumes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {resumes.map((r) => (
                <div
                  key={r.id}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors",
                    activeResume?.id === r.id
                      ? "border-primary bg-primary/10 text-foreground"
                      : "bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedResumeId(r.id);
                      setActiveMatchId(null);
                    }}
                    className="flex items-center gap-2 font-medium"
                  >
                    <FileText className="h-3.5 w-3.5 text-primary" />
                    <span>{r.title}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {r.fileType}
                    </Badge>
                    {r.isPrimary ? (
                      <Badge variant="success" className="text-[10px]">
                        Primary
                      </Badge>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${r.title}`}
                    onClick={() => void handleDeleteResume(r.id)}
                    className="ml-1 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {loading ? (
            <Card>
              <CardContent className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading resume dashboard...
              </CardContent>
            </Card>
          ) : !activeResume ? (
            <EmptyState
              icon={FileText}
              title="No analyzed resumes yet"
              description="Upload your MERN Stack Developer PDF or DOCX resume above to extract skills, estimate experience, and match against jobs."
            />
          ) : (
            <>
              {/* Resume Dashboard KPIs */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  title="Resume Name"
                  value={activeResume.title}
                  helper={activeResume.fileName}
                  icon={FileText}
                />
                <StatCard
                  title="Upload Date"
                  value={new Date(activeResume.createdAt).toLocaleDateString(
                    "en-IN",
                    { day: "2-digit", month: "short", year: "numeric" }
                  )}
                  helper={`Analyzed via ${activeResume.analysisMode ?? "manual"}`}
                  icon={Calendar}
                />
                <StatCard
                  title="Experience"
                  value={activeResume.experienceLabel ?? "Not extracted"}
                  helper={`${activeResume.extractedSkills.length} technical skills found`}
                  icon={Briefcase}
                />
                <StatCard
                  title="Top Job Match Score"
                  value={topMatchScore > 0 ? `${topMatchScore}%` : "—"}
                  helper={`${activeResume.jobMatches.length} jobs scored`}
                  icon={Sparkles}
                />
              </div>

              {/* Extracted Skills + Missing Skills Summary */}
              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Extracted Skills</CardTitle>
                    <CardDescription>
                      {activeResume.summary ??
                        "Technical capabilities identified from resume text."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    {activeResume.extractedSkills.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No extracted skills recorded for this resume.
                      </p>
                    ) : (
                      activeResume.extractedSkills.map((skill) => (
                        <Badge key={skill} variant="secondary">
                          {skill}
                        </Badge>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Missing Skills Across Top Jobs
                    </CardTitle>
                    <CardDescription>
                      Gaps detected when comparing your resume against job
                      descriptions.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    {aggregatedMissingSkills.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No skill gaps detected across your matched jobs.
                      </p>
                    ) : (
                      aggregatedMissingSkills.map((skill) => (
                        <Badge key={skill} variant="warning">
                          {skill}
                        </Badge>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Recommended Jobs + Editable Cover Letter & Q&A */}
              <div className="grid gap-6 lg:grid-cols-12">
                <Card className="lg:col-span-7">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0">
                    <div className="space-y-1">
                      <CardTitle className="text-base">
                        Recommended Jobs
                      </CardTitle>
                      <CardDescription>
                        Ranked by resume compatibility. Generate and edit cover
                        letters before applying.
                      </CardDescription>
                    </div>
                    <Badge variant="outline">
                      {activeResume.jobMatches.length} matched
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {activeResume.jobMatches.length === 0 ? (
                      <EmptyState
                        icon={Briefcase}
                        title="No job matches saved yet"
                        description="Discover or add jobs on the Jobs page, then click Match Against All Jobs."
                        action={
                          <Button size="sm" asChild variant="outline">
                            <Link href="/jobs">Go to Job Discovery</Link>
                          </Button>
                        }
                      />
                    ) : (
                      activeResume.jobMatches.map((match) => {
                        const isSelected = activeMatchId === match.id;
                        const isApplied =
                          (match.job.applications?.length ?? 0) > 0;

                        return (
                          <div
                            key={match.id}
                            className={cn(
                              "space-y-3 rounded-xl border p-4 transition-colors",
                              isSelected
                                ? "border-primary bg-primary/5"
                                : "bg-background/60"
                            )}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-foreground">
                                    {match.job.title}
                                  </p>
                                  <Badge variant="success">
                                    {match.matchScore}% match
                                  </Badge>
                                  {isApplied ? (
                                    <Badge variant="info">Applied</Badge>
                                  ) : null}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {match.job.company.name} ·{" "}
                                  {match.job.location} ({match.job.workMode})
                                  {match.job.salaryDisplay
                                    ? ` · ${match.job.salaryDisplay}`
                                    : ""}
                                </p>
                              </div>

                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={isSelected ? "default" : "outline"}
                                  disabled={generatingJobId === match.job.id}
                                  onClick={() => {
                                    if (match.coverLetter) {
                                      setActiveMatchId(match.id);
                                    } else {
                                      void handleGenerateMaterials(
                                        match.job.id
                                      );
                                    }
                                  }}
                                >
                                  {generatingJobId === match.job.id ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      Generating...
                                    </>
                                  ) : match.coverLetter ? (
                                    "Edit Materials"
                                  ) : (
                                    <>
                                      <Sparkles className="h-3.5 w-3.5" />
                                      Cover Letter & Q&A
                                    </>
                                  )}
                                </Button>
                              </div>
                            </div>

                            {match.notes ? (
                              <p className="text-xs text-muted-foreground">
                                {match.notes}
                              </p>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              {match.matchedSkills.map((s) => (
                                <Badge key={s} variant="secondary">
                                  ✓ {s}
                                </Badge>
                              ))}
                              {match.missingSkills.map((s) => (
                                <Badge key={s} variant="warning">
                                  Missing: {s}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>

                {/* Editable Cover Letter & Q&A Studio */}
                <Card className="lg:col-span-5">
                  <CardHeader>
                    <CardTitle className="text-base">
                      Cover Letter & Application Answers
                    </CardTitle>
                    <CardDescription>
                      {activeMatch
                        ? `Tailored for ${activeMatch.job.title} at ${activeMatch.job.company.name}. Edit freely before submitting.`
                        : "Select a matched job on the left to generate and edit your cover letter and application answers."}
                    </CardDescription>
                  </CardHeader>

                  {activeMatch ? (
                    <>
                      <CardContent className="space-y-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <Label htmlFor="cover-letter-editor">
                              Personalized Cover Letter
                            </Label>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                void handleGenerateMaterials(activeMatch.job.id)
                              }
                              disabled={generatingJobId === activeMatch.job.id}
                              className="h-7 px-2 text-xs"
                            >
                              Regenerate
                            </Button>
                          </div>
                          <textarea
                            id="cover-letter-editor"
                            rows={8}
                            value={draftCoverLetter}
                            onChange={(e) =>
                              setDraftCoverLetter(e.target.value)
                            }
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                        </div>

                        <div className="space-y-3">
                          <Label>Common Application Questions</Label>
                          {draftAnswers.map((qa, index) => (
                            <div
                              key={qa.id}
                              className="space-y-1.5 rounded-lg border bg-muted/20 p-3"
                            >
                              <p className="text-xs font-medium text-foreground">
                                {index + 1}. {qa.question}
                              </p>
                              <textarea
                                rows={3}
                                value={qa.answer}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setDraftAnswers((prev) =>
                                    prev.map((item) =>
                                      item.id === qa.id
                                        ? { ...item, answer: nextVal }
                                        : item
                                    )
                                  );
                                }}
                                className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                              />
                            </div>
                          ))}
                        </div>
                      </CardContent>

                      <CardFooter className="flex flex-wrap justify-between gap-2 border-t pt-4">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={savingEdits}
                          onClick={() => void handleSaveEdits()}
                        >
                          {savingEdits ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          Save Edits
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          disabled={submittingApp}
                          onClick={() => void handleSubmitApplication()}
                        >
                          {submittingApp ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          Submit Application
                        </Button>
                      </CardFooter>
                    </>
                  ) : (
                    <CardContent>
                      <EmptyState
                        icon={Sparkles}
                        title="No job selected"
                        description="Click 'Cover Letter & Q&A' on any recommended job to generate personalized materials you can edit before applying."
                      />
                    </CardContent>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
