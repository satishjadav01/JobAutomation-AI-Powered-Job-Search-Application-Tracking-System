"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  LogIn,
  Mail,
  MailCheck,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unplug,
  XCircle,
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
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type EmailCategoryKey =
  | "APPLICATION_CONFIRMATION"
  | "INTERVIEW_INVITATION"
  | "ASSESSMENT"
  | "REJECTION"
  | "OFFER_LETTER"
  | "OTHER";

const CATEGORY_META: Record<
  EmailCategoryKey,
  {
    label: string;
    variant: "success" | "info" | "warning" | "destructive" | "secondary" | "outline";
  }
> = {
  APPLICATION_CONFIRMATION: {
    label: "Application Confirmation",
    variant: "secondary",
  },
  INTERVIEW_INVITATION: {
    label: "Interview Invitation",
    variant: "info",
  },
  ASSESSMENT: {
    label: "Assessment",
    variant: "warning",
  },
  REJECTION: {
    label: "Rejection",
    variant: "destructive",
  },
  OFFER_LETTER: {
    label: "Offer Letter",
    variant: "success",
  },
  OTHER: {
    label: "Other",
    variant: "outline",
  },
};

const ALL_CATEGORIES: EmailCategoryKey[] = [
  "APPLICATION_CONFIRMATION",
  "INTERVIEW_INVITATION",
  "ASSESSMENT",
  "REJECTION",
  "OFFER_LETTER",
  "OTHER",
];

interface EmailRecord {
  id: string;
  applicationId?: string | null;
  sender: string;
  recipient: string;
  subject: string;
  bodyPreview: string;
  direction: "INBOUND" | "OUTBOUND";
  category: EmailCategoryKey;
  matchConfidence?: number | null;
  autoUpdatedStatus: boolean;
  suggestedReply?: string | null;
  replyApproved: boolean;
  replySent: boolean;
  replySentAt?: string | null;
  isRead: boolean;
  receivedAt: string;
  application?: {
    id: string;
    status: string;
    job: { title: string; company: { name: string } };
  } | null;
}

interface EmailStats {
  totalResponses: number;
  interviewInvitations: number;
  rejections: number;
  applicationConfirmations: number;
  assessments: number;
  offerLetters: number;
  pendingResponses: number;
  unreadCount: number;
}

interface GmailStatus {
  oauthConfigured: boolean;
  connected: boolean;
  gmailAddress: string | null;
  scope: string | null;
  lastSyncedAt: string | null;
  reason?: string;
}

export function EmailsView() {
  const { user, isLoading: authLoading, refreshUser } = useAuth();

  const [emails, setEmails] = React.useState<EmailRecord[]>([]);
  const [stats, setStats] = React.useState<EmailStats>({
    totalResponses: 0,
    interviewInvitations: 0,
    rejections: 0,
    applicationConfirmations: 0,
    assessments: 0,
    offerLetters: 0,
    pendingResponses: 0,
    unreadCount: 0,
  });
  const [gmail, setGmail] = React.useState<GmailStatus | null>(null);

  const [categoryFilter, setCategoryFilter] = React.useState<
    EmailCategoryKey | "ALL"
  >("ALL");
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [draftReply, setDraftReply] = React.useState("");
  const [approvalChecked, setApprovalChecked] = React.useState(false);

  const [loading, setLoading] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [savingReply, setSavingReply] = React.useState(false);
  const [sendingReply, setSendingReply] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadEmails = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (unreadOnly) params.set("unreadOnly", "true");
      if (search.trim()) params.set("q", search.trim());

      const res = await apiRequest<{
        items: EmailRecord[];
        stats: EmailStats;
        gmail: GmailStatus;
      }>(`/emails?${params.toString()}`);

      setEmails(res.items);
      setStats(res.stats);
      setGmail(res.gmail);
      if (res.items.length > 0) {
        setSelectedId((prev) =>
          prev && res.items.some((e) => e.id === prev) ? prev : res.items[0].id
        );
      } else {
        setSelectedId(null);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load emails."
      );
    } finally {
      setLoading(false);
    }
  }, [user, categoryFilter, unreadOnly, search]);

  React.useEffect(() => {
    void loadEmails();
  }, [loadEmails]);

  const selectedEmail = React.useMemo(
    () => emails.find((e) => e.id === selectedId) ?? null,
    [emails, selectedId]
  );

  React.useEffect(() => {
    setDraftReply(selectedEmail?.suggestedReply ?? "");
    setApprovalChecked(false);
  }, [selectedEmail]);

  const handleConnectGmail = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ authUrl: string }>("/emails/oauth/url");
      window.location.href = res.authUrl;
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to initiate Gmail OAuth 2.0."
      );
    }
  };

  const handleDisconnectGmail = async () => {
    setError(null);
    try {
      await apiRequest("/emails/oauth/disconnect", { method: "DELETE" });
      setBanner("Disconnected Gmail OAuth 2.0 session.");
      await loadEmails();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to disconnect Gmail."
      );
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiRequest<{
        syncedCount: number;
        skippedDuplicates: number;
        autoUpdatedApplications: number;
      }>("/emails/sync", { method: "POST" });
      setBanner(
        `Synced ${res.syncedCount} emails (${res.skippedDuplicates} duplicates skipped, ${res.autoUpdatedApplications} application statuses updated).`
      );
      await Promise.all([loadEmails(), refreshUser()]);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Gmail inbox sync failed."
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await apiRequest(`/emails/${id}/read`, { method: "PATCH" });
      setEmails((prev) =>
        prev.map((e) => (e.id === id ? { ...e, isRead: true } : e))
      );
      setStats((prev) => ({
        ...prev,
        unreadCount: Math.max(0, prev.unreadCount - 1),
      }));
      await refreshUser();
    } catch {
      // ignore
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedEmail) return;
    setSavingReply(true);
    setError(null);
    try {
      await apiRequest(`/emails/${selectedEmail.id}/reply`, {
        method: "PATCH",
        body: JSON.stringify({ suggestedReply: draftReply }),
      });
      setBanner("Saved suggested reply draft.");
      await loadEmails();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save reply draft."
      );
    } finally {
      setSavingReply(false);
    }
  };

  const handleApproveAndSend = async () => {
    if (!selectedEmail || !approvalChecked) return;
    setSendingReply(true);
    setError(null);
    try {
      await apiRequest(`/emails/${selectedEmail.id}/send-reply`, {
        method: "POST",
        body: JSON.stringify({
          approved: true,
          replyText: draftReply,
        }),
      });
      setBanner(`Approved reply sent to ${selectedEmail.sender}.`);
      await Promise.all([loadEmails(), refreshUser()]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to send approved reply."
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteEmail = async (id: string) => {
    try {
      await apiRequest(`/emails/${id}`, { method: "DELETE" });
      await Promise.all([loadEmails(), refreshUser()]);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to delete email."
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employer Emails & Gmail Sync"
        description="Detect interview invitations, assessments, confirmations, rejections, and offers via Gmail OAuth 2.0."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {stats.unreadCount > 0 ? (
                <Badge variant="default">{stats.unreadCount} unread</Badge>
              ) : null}
              {gmail?.connected ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => void handleSync()}
                    disabled={syncing}
                  >
                    {syncing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    Sync Gmail
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleDisconnectGmail()}
                  >
                    <Unplug className="h-4 w-4" />
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => void handleConnectGmail()}>
                  <Mail className="h-4 w-4" />
                  Connect Gmail (OAuth 2.0)
                </Button>
              )}
            </div>
          )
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
          icon={Inbox}
          title="Sign in to view employer responses"
          description="Connect Gmail via OAuth 2.0 to automatically detect employer replies, update application statuses, and review suggested replies."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* OAuth Connection & Security Status */}
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">
                      Gmail OAuth 2.0 Integration
                    </span>
                    <Badge
                      variant={
                        gmail?.connected
                          ? "success"
                          : gmail?.oauthConfigured
                            ? "secondary"
                            : "warning"
                      }
                    >
                      {gmail?.connected
                        ? `Connected (${gmail.gmailAddress ?? "Authorized"})`
                        : gmail?.oauthConfigured
                          ? "Ready to Connect"
                          : "OAuth Credentials Unavailable"}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {gmail?.connected
                      ? `Minimum scopes (${gmail.scope}). Tokens encrypted at rest; replies never sent without your approval.`
                      : gmail?.reason ??
                        "Requests minimum Gmail scopes (gmail.readonly + gmail.send). Replies require explicit approval."}
                  </p>
                </div>
              </div>
              {gmail?.lastSyncedAt ? (
                <span className="font-mono text-[11px] text-muted-foreground">
                  Last synced: {new Date(gmail.lastSyncedAt).toLocaleString()}
                </span>
              ) : null}
            </CardContent>
          </Card>

          {/* 5 Required Email Dashboard Statistics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              title="Total Responses"
              value={String(stats.totalResponses)}
              helper={`${stats.unreadCount} unread`}
              icon={Mail}
            />
            <StatCard
              title="Interview Invitations"
              value={String(stats.interviewInvitations)}
              helper={`${stats.assessments} assessments · ${stats.offerLetters} offers`}
              icon={Sparkles}
            />
            <StatCard
              title="Rejections"
              value={String(stats.rejections)}
              helper="Employer decline notices"
              icon={XCircle}
            />
            <StatCard
              title="Application Confirmations"
              value={String(stats.applicationConfirmations)}
              helper="Confirmed receipt emails"
              icon={MailCheck}
            />
            <StatCard
              title="Pending Responses"
              value={String(stats.pendingResponses)}
              helper="Applied / Under Review"
              icon={Clock}
            />
          </div>

          {/* Filters */}
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:w-80">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search sender, subject, or content..."
                    className="pl-8"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={unreadOnly ? "default" : "outline"}
                  onClick={() => setUnreadOnly((v) => !v)}
                >
                  Unread Only ({stats.unreadCount})
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoryFilter("ALL")}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    categoryFilter === "ALL"
                      ? "border-primary bg-primary/15 text-foreground"
                      : "bg-muted/30 text-muted-foreground hover:text-foreground"
                  )}
                >
                  All Categories
                </button>
                {ALL_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                      categoryFilter === cat
                        ? "border-primary bg-primary/15 text-foreground"
                        : "bg-muted/30 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Feed + Suggested Reply Approval Studio */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className="text-base">
                  Employer Correspondence
                </CardTitle>
                <CardDescription>
                  Click an email to inspect matched application updates and
                  review the suggested reply.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {loading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Loading messages...
                  </p>
                ) : emails.length === 0 ? (
                  <EmptyState
                    icon={Inbox}
                    title="No matching emails"
                    description="Connect Gmail and click Sync Gmail, or adjust your category/search filters."
                  />
                ) : (
                  emails.map((item) => {
                    const meta = CATEGORY_META[item.category];
                    const isSelected = selectedId === item.id;

                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedId(item.id);
                          if (!item.isRead) void handleMarkRead(item.id);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedId(item.id);
                          }
                        }}
                        className={cn(
                          "cursor-pointer space-y-2 rounded-xl border p-4 transition-colors",
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "bg-background/60 hover:bg-accent/40"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {!item.isRead ? (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                            ) : null}
                            <p className="text-sm font-semibold text-foreground">
                              {item.subject}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                            {item.autoUpdatedStatus ? (
                              <Badge variant="success" className="text-[10px]">
                                Auto-updated status
                              </Badge>
                            ) : null}
                            {item.replySent ? (
                              <Badge variant="outline" className="text-[10px]">
                                Replied
                              </Badge>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>
                            {item.direction === "OUTBOUND" ? "To: " : "From: "}
                            {item.direction === "OUTBOUND"
                              ? item.recipient
                              : item.sender}
                          </span>
                          <span className="font-mono">
                            {new Date(item.receivedAt).toLocaleDateString()}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {item.bodyPreview}
                        </p>

                        <div className="flex items-center justify-between pt-1">
                          {item.application ? (
                            <Link
                              href={`/applications/${item.application.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs font-medium text-primary hover:underline"
                            >
                              Matched: {item.application.job.title} at{" "}
                              {item.application.job.company.name}
                              {item.matchConfidence
                                ? ` (${Math.round(item.matchConfidence * 100)}%)`
                                : ""}
                            </Link>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              Unmatched application
                            </span>
                          )}

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Delete email"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteEmail(item.id);
                            }}
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Suggested Reply Review & Approval Studio */}
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="text-base">
                  Suggested Reply (Approval Required)
                </CardTitle>
                <CardDescription>
                  {selectedEmail
                    ? `Review and edit before approving send to ${selectedEmail.sender}.`
                    : "Select an inbound employer email to review or approve a suggested reply."}
                </CardDescription>
              </CardHeader>

              {selectedEmail ? (
                <>
                  <CardContent className="space-y-4">
                    <div className="rounded-lg border bg-muted/20 p-3 text-xs">
                      <p className="font-medium text-foreground">
                        {selectedEmail.subject}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                        {selectedEmail.bodyPreview}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="suggested-reply-editor">
                        Suggested Reply Draft
                      </Label>
                      <textarea
                        id="suggested-reply-editor"
                        rows={8}
                        value={draftReply}
                        onChange={(e) => setDraftReply(e.target.value)}
                        placeholder="Write or edit your reply..."
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs leading-relaxed"
                      />
                    </div>

                    <label className="flex items-start gap-2 rounded-lg border bg-muted/20 p-3 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={approvalChecked}
                        onChange={(e) => setApprovalChecked(e.target.checked)}
                        className="mt-0.5 rounded border-input"
                      />
                      <span>
                        I have reviewed this reply and explicitly approve
                        sending it via Gmail API.
                      </span>
                    </label>
                  </CardContent>

                  <CardFooter className="flex flex-wrap justify-between gap-2 border-t pt-4">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={savingReply || !draftReply.trim()}
                      onClick={() => void handleSaveDraft()}
                    >
                      {savingReply ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Draft
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        sendingReply || !approvalChecked || !draftReply.trim()
                      }
                      onClick={() => void handleApproveAndSend()}
                    >
                      {sendingReply ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Approve & Send Reply
                    </Button>
                  </CardFooter>
                </>
              ) : (
                <CardContent>
                  <EmptyState
                    icon={Mail}
                    title="No email selected"
                    description="Select an employer message from the left to inspect its category and review the suggested reply."
                  />
                </CardContent>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
