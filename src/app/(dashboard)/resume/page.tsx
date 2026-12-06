"use client";

import * as React from "react";
import Link from "next/link";
import { FileText, LogIn, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiRequest } from "@/lib/api-client";

interface ResumeRecord {
  id: string;
  title: string;
  fileName: string;
  summary?: string | null;
  isPrimary: boolean;
}

interface SkillRecord {
  id: string;
  name: string;
  category?: string | null;
  proficiency: number;
}

export default function ResumePage() {
  const { user, isLoading: authLoading } = useAuth();
  const [resumes, setResumes] = React.useState<ResumeRecord[]>([]);
  const [skills, setSkills] = React.useState<SkillRecord[]>([]);
  const [title, setTitle] = React.useState("");
  const [fileName, setFileName] = React.useState("");
  const [skillName, setSkillName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const loadProfile = React.useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiRequest<{
        resumes: ResumeRecord[];
        skills: SkillRecord[];
      }>("/profile");
      setResumes(data.resumes);
      setSkills(data.skills);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load resumes."
      );
    }
  }, [user]);

  React.useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleAddResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !fileName.trim()) return;
    setError(null);
    try {
      await apiRequest("/profile/resumes", {
        method: "POST",
        body: JSON.stringify({
          title,
          fileName,
          isPrimary: resumes.length === 0,
        }),
      });
      setTitle("");
      setFileName("");
      await loadProfile();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save resume."
      );
    }
  };

  const handleDeleteResume = async (id: string) => {
    await apiRequest(`/profile/resumes/${id}`, { method: "DELETE" });
    setResumes((prev) => prev.filter((r) => r.id !== id));
  };

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim()) return;
    await apiRequest("/profile/skills", {
      method: "POST",
      body: JSON.stringify({ name: skillName, proficiency: 90 }),
    });
    setSkillName("");
    await loadProfile();
  };

  const handleDeleteSkill = async (id: string) => {
    await apiRequest(`/profile/skills/${id}`, { method: "DELETE" });
    setSkills((prev) => prev.filter((s) => s.id !== id));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume & Skills"
        description="Manage master resumes, tailored versions, and core skills in PostgreSQL."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : null
        }
      />

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {!authLoading && !user ? (
        <EmptyState
          icon={FileText}
          title="Sign in to manage resumes and skills"
          description="Your resumes and skill matrix are stored securely per account in PostgreSQL."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div className="space-y-1">
                <CardTitle className="text-base">Resume Versions</CardTitle>
                <CardDescription>
                  Store tailored resumes mapped to specific target roles.
                </CardDescription>
              </div>
              <Badge variant="secondary">{resumes.length} versions</Badge>
            </CardHeader>
            <CardContent className="space-y-5">
              <form
                onSubmit={handleAddResume}
                className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-3"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="res-title">Label</Label>
                  <Input
                    id="res-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Staff Frontend"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="res-file">File Name</Label>
                  <Input
                    id="res-file"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    placeholder="Frontend_v4.pdf"
                    required
                  />
                </div>
                <div className="flex items-end">
                  <Button type="submit" size="sm" className="w-full">
                    <Plus className="h-4 w-4" />
                    Add Resume
                  </Button>
                </div>
              </form>

              {resumes.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No resumes saved yet"
                  description="Add your first resume version above."
                />
              ) : (
                <div className="space-y-2.5">
                  {resumes.map((resume) => (
                    <div
                      key={resume.id}
                      className="flex items-center justify-between rounded-lg border bg-card px-4 py-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {resume.title}
                          </span>
                          {resume.isPrimary ? (
                            <Badge variant="success" className="text-[10px]">
                              Primary
                            </Badge>
                          ) : null}
                        </div>
                        <p className="font-mono text-xs text-muted-foreground">
                          {resume.fileName}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => void handleDeleteResume(resume.id)}
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Core Skills</CardTitle>
              <CardDescription>
                Used for job compatibility scoring.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleAddSkill} className="flex gap-2">
                <Input
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Add skill (e.g. React)..."
                />
                <Button type="submit" size="sm">
                  Add
                </Button>
              </form>

              <div className="flex flex-wrap gap-2">
                {skills.map((skill) => (
                  <Badge
                    key={skill.id}
                    variant="secondary"
                    className="gap-1.5 py-1 pl-2.5 pr-1.5"
                  >
                    <span>{skill.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${skill.name}`}
                      onClick={() => void handleDeleteSkill(skill.id)}
                      className="rounded-sm p-0.5 text-muted-foreground hover:text-destructive"
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
