"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Loader2, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/components/providers/auth-provider";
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
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

interface ProfilePayload {
  user: { fullName: string; email: string };
  profile: {
    headline?: string | null;
    phone?: string | null;
    location?: string | null;
    targetRole?: string | null;
    experienceYears?: number | null;
    education?: string | null;
    noticePeriod?: string | null;
    linkedinUrl?: string | null;
    githubUrl?: string | null;
    portfolioUrl?: string | null;
  } | null;
  resumes?: { id: string; title: string; fileName: string; isPrimary: boolean }[];
  automationSettings: {
    autoDiscoverJobs: boolean;
    autoApplyEnabled?: boolean;
    autoTailorResume: boolean;
    compactDensity: boolean;
    emailNotifications: boolean;
    requireApprovalBeforeApply: boolean;
    dailyApplicationLimit: number;
    minMatchScore: number;
    preferredLocations?: string[];
    preferredRoles?: string[];
    primaryResumeId?: string | null;
    timezone: string;
  } | null;
}

export function SettingsPanels() {
  const { theme, setTheme } = useTheme();
  const { user, refreshUser } = useAuth();
  const [mounted, setMounted] = React.useState(false);

  const [fullName, setFullName] = React.useState("Alex Morgan");
  const [email, setEmail] = React.useState("alex@jobpilot.ai");
  const [targetRole, setTargetRole] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [experienceYears, setExperienceYears] = React.useState("1.5");
  const [education, setEducation] = React.useState("");
  const [noticePeriod, setNoticePeriod] = React.useState("");
  const [linkedinUrl, setLinkedinUrl] = React.useState("");
  const [githubUrl, setGithubUrl] = React.useState("");
  const [portfolioUrl, setPortfolioUrl] = React.useState("");
  const [resumes, setResumes] = React.useState<
    { id: string; title: string; fileName: string; isPrimary: boolean }[]
  >([]);
  const [primaryResumeId, setPrimaryResumeId] = React.useState("");
  const [autoDiscoverJobs, setAutoDiscoverJobs] = React.useState(false);
  const [autoApplyEnabled, setAutoApplyEnabled] = React.useState(false);
  const [autoTailorResume, setAutoTailorResume] = React.useState(false);
  const [compactDensity, setCompactDensity] = React.useState(false);
  const [emailNotifications, setEmailNotifications] = React.useState(true);
  const [requireApproval, setRequireApproval] = React.useState(true);
  const [dailyApplicationLimit, setDailyApplicationLimit] = React.useState("10");
  const [minMatchScore, setMinMatchScore] = React.useState("75");
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");

  const [saving, setSaving] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!user) return;
    apiRequest<ProfilePayload>("/profile")
      .then((data) => {
        setFullName(data.user.fullName);
        setEmail(data.user.email);
        setTargetRole(data.profile?.targetRole ?? "");
        setLocation(data.profile?.location ?? "");
        setPhone(data.profile?.phone ?? "");
        setExperienceYears(
          data.profile?.experienceYears !== null &&
            data.profile?.experienceYears !== undefined
            ? String(data.profile.experienceYears)
            : "1.5"
        );
        setEducation(data.profile?.education ?? "");
        setNoticePeriod(data.profile?.noticePeriod ?? "");
        setLinkedinUrl(data.profile?.linkedinUrl ?? "");
        setGithubUrl(data.profile?.githubUrl ?? "");
        setPortfolioUrl(data.profile?.portfolioUrl ?? "");
        if (data.resumes) setResumes(data.resumes);
        if (data.automationSettings) {
          setAutoDiscoverJobs(data.automationSettings.autoDiscoverJobs);
          setAutoApplyEnabled(
            Boolean(data.automationSettings.autoApplyEnabled)
          );
          setAutoTailorResume(data.automationSettings.autoTailorResume);
          setCompactDensity(data.automationSettings.compactDensity);
          setEmailNotifications(data.automationSettings.emailNotifications);
          setRequireApproval(
            data.automationSettings.requireApprovalBeforeApply
          );
          setDailyApplicationLimit(
            String(data.automationSettings.dailyApplicationLimit ?? 10)
          );
          setMinMatchScore(String(data.automationSettings.minMatchScore ?? 75));
          setPrimaryResumeId(data.automationSettings.primaryResumeId ?? "");
          setTimezone(data.automationSettings.timezone || "Asia/Kolkata");
        }
      })
      .catch(() => undefined);
  }, [user]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      await Promise.all([
        apiRequest("/profile", {
          method: "PUT",
          body: JSON.stringify({
            fullName,
            targetRole: targetRole || undefined,
            location: location || undefined,
            phone: phone || null,
            experienceYears: experienceYears ? Number(experienceYears) : null,
            education: education || null,
            noticePeriod: noticePeriod || null,
            linkedinUrl: linkedinUrl || "",
            githubUrl: githubUrl || "",
            portfolioUrl: portfolioUrl || "",
          }),
        }),
        apiRequest("/automation/settings", {
          method: "PUT",
          body: JSON.stringify({
            autoDiscoverJobs,
            autoApplyEnabled,
            autoTailorResume,
            compactDensity,
            emailNotifications,
            requireApprovalBeforeApply: autoApplyEnabled ? false : requireApproval,
            dailyApplicationLimit: Number(dailyApplicationLimit) || 10,
            minMatchScore: Number(minMatchScore) || 75,
            primaryResumeId: primaryResumeId || null,
            timezone: timezone.trim() || "Asia/Kolkata",
          }),
        }),
      ]);
      await refreshUser();
      setSavedNotice("Saved to PostgreSQL");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save preferences."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Profile & Workspace</CardTitle>
          <CardDescription>
            {user
              ? "Changes persist directly to your UserProfile and AutomationSetting tables."
              : "Sign in to persist profile and automation preferences to PostgreSQL."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="full-name">Full Name</Label>
              <Input
                id="full-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input id="email" type="email" value={email} disabled />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="target-role">Target Role</Label>
              <Input
                id="target-role"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Senior Full-Stack Engineer"
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="location">Preferred Location</Label>
              <Input
                id="location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. San Francisco, CA"
                disabled={!user}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="phone">Phone Number</Label>
              <Input
                id="phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 ..."
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="exp-years">Experience (Years)</Label>
              <Input
                id="exp-years"
                type="number"
                step="0.5"
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notice-period">Notice Period</Label>
              <Input
                id="notice-period"
                value={noticePeriod}
                onChange={(e) => setNoticePeriod(e.target.value)}
                placeholder="Immediate / 15 days"
                disabled={!user}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="education">Education</Label>
              <Input
                id="education"
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                placeholder="e.g. B.Tech Computer Engineering"
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="primary-resume">Auto-Apply Resume</Label>
              <select
                id="primary-resume"
                value={primaryResumeId}
                onChange={(e) => setPrimaryResumeId(e.target.value)}
                disabled={!user}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
              >
                <option value="">Use Primary Resume</option>
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.fileName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="linkedin-url">LinkedIn URL</Label>
              <Input
                id="linkedin-url"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/..."
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="github-url">GitHub URL</Label>
              <Input
                id="github-url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/..."
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="portfolio-url">Portfolio URL</Label>
              <Input
                id="portfolio-url"
                value={portfolioUrl}
                onChange={(e) => setPortfolioUrl(e.target.value)}
                placeholder="https://..."
                disabled={!user}
              />
            </div>
          </div>

          <Separator />

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="min-match-score">Min Match Score (%)</Label>
              <Input
                id="min-match-score"
                type="number"
                min={0}
                max={100}
                value={minMatchScore}
                onChange={(e) => setMinMatchScore(e.target.value)}
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="daily-limit">Daily Application Limit</Label>
              <Input
                id="daily-limit"
                type="number"
                min={1}
                max={100}
                value={dailyApplicationLimit}
                onChange={(e) => setDailyApplicationLimit(e.target.value)}
                disabled={!user}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="app-timezone">Schedule Timezone</Label>
              <Input
                id="app-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="Asia/Kolkata"
                disabled={!user}
              />
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="hourly-discovery">
                  30-Minute Automatic Job Sync (Every 30 Minutes)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Runs via BullMQ + Redis on cron */30 * * * * in your timezone.
                </p>
              </div>
              <Switch
                id="hourly-discovery"
                checked={autoDiscoverJobs}
                onCheckedChange={setAutoDiscoverJobs}
                disabled={!user}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="auto-apply-enabled">
                  Fully Automatic Application Submission (No Manual Approval)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Automatically fills and submits eligible portals (≥ {minMatchScore}% match) using verified profile & resume data. Stops safely on CAPTCHA/MFA.
                </p>
              </div>
              <Switch
                id="auto-apply-enabled"
                checked={autoApplyEnabled}
                onCheckedChange={(checked) => {
                  setAutoApplyEnabled(checked);
                  if (checked) setRequireApproval(false);
                }}
                disabled={!user}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="auto-queue">
                  Auto-queue matching jobs & recruiter outreach
                </Label>
                <p className="text-xs text-muted-foreground">
                  Automatically prepares cover letters, answers, and personalized HR emails for high-match jobs.
                </p>
              </div>
              <Switch
                id="auto-queue"
                checked={autoTailorResume}
                onCheckedChange={setAutoTailorResume}
                disabled={!user}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="compact-mode">Compact table density</Label>
                <p className="text-xs text-muted-foreground">
                  Show tighter row padding across Jobs and Applications tables.
                </p>
              </div>
              <Switch
                id="compact-mode"
                checked={compactDensity}
                onCheckedChange={setCompactDensity}
                disabled={!user}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="workspace-alerts">Email notifications</Label>
                <p className="text-xs text-muted-foreground">
                  Receive workspace updates when employer replies arrive.
                </p>
              </div>
              <Switch
                id="workspace-alerts"
                checked={emailNotifications}
                onCheckedChange={setEmailNotifications}
                disabled={!user}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="approval-gate">
                  Require manual approval before applying
                </Label>
                <p className="text-xs text-muted-foreground">
                  Keep outbound submissions manual until reviewed.
                </p>
              </div>
              <Switch
                id="approval-gate"
                checked={requireApproval}
                onCheckedChange={setRequireApproval}
                disabled={!user}
              />
            </div>
          </div>
        </CardContent>
        <CardFooter className="justify-between border-t pt-4">
          <div className="text-xs text-muted-foreground">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1 text-emerald-500">
                <Check className="h-3.5 w-3.5" />
                {savedNotice}
              </span>
            ) : user ? (
              "Connected to PostgreSQL"
            ) : (
              "Not signed in"
            )}
          </div>
          {user ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                type="button"
                variant="destructive"
                onClick={async () => {
                  setError(null);
                  setSavedNotice(null);
                  try {
                    await apiRequest("/automation/stop", { method: "POST" });
                    setAutoDiscoverJobs(false);
                    setAutoApplyEnabled(false);
                    setSavedNotice("Emergency Stop: All automation paused");
                  } catch (err) {
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : "Failed to stop automation."
                    );
                  }
                }}
              >
                Emergency Stop Automation
              </Button>
              <Button
                size="sm"
                type="button"
                onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Save Preferences"
              )}
            </Button>
            </div>
          ) : (
            <Button size="sm" asChild>
              <Link href="/login">Sign In to Save</Link>
            </Button>
          )}
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Appearance</CardTitle>
            <Badge variant="outline">Theme</Badge>
          </div>
          <CardDescription>
            Switch between dark, light, or system-matched surfaces.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = mounted && theme === option.value;

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTheme(option.value)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-muted/20 text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {option.label}
                </span>
                {active ? (
                  <Badge variant="default" className="text-[10px]">
                    Active
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
