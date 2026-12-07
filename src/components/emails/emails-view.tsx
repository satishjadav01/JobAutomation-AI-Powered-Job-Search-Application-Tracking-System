"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Inbox,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  MailCheck,
  Plug,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type EmailCategoryKey =
  | "APPLICATION_CONFIRMATION"
  | "INTERVIEW_INVITATION"
  | "ASSESSMENT"
  | "ASSESSMENT_REQUEST"
  | "SHORTLISTED"
  | "RECRUITER_FOLLOW_UP"
  | "ADDITIONAL_INFORMATION"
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
  ASSESSMENT_REQUEST: {
    label: "Assessment Request",
    variant: "warning",
  },
  SHORTLISTED: {
    label: "Shortlisted",
    variant: "success",
  },
  RECRUITER_FOLLOW_UP: {
    label: "Recruiter Follow-Up",
    variant: "info",
  },
  ADDITIONAL_INFORMATION: {
    label: "Additional Info",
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
  "SHORTLISTED",
  "ASSESSMENT",
  "ASSESSMENT_REQUEST",
  "RECRUITER_FOLLOW_UP",
  "ADDITIONAL_INFORMATION",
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
  appPasswordSupported?: boolean;
  connected: boolean;
  authMethod?: "OAUTH" | "APP_PASSWORD" | null;
  gmailAddress: string | null;
  scope: string | null;
  lastSyncedAt: string | null;
  reason?: string;
}

export function EmailsView() {
  const { user, isLoading: authLoading, refreshUser } = useAuth();

  const [emails, setEmails] = React.useState<EmailRecord[]>([]);
  const [totalMatching, setTotalMatching] = React.useState(0);
  const [limit, setLimit] = React.useState(100);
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
  const [directionFilter, setDirectionFilter] = React.useState<
    "ALL" | "INBOUND" | "OUTBOUND"
  >("ALL");
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [syncFolder, setSyncFolder] = React.useState<"ALL_MAIL" | "INBOX">(
    "ALL_MAIL"
  );
  const [syncLimit, setSyncLimit] = React.useState<number>(100);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [draftReply, setDraftReply] = React.useState("");
  const [approvalChecked, setApprovalChecked] = React.useState(false);

  const [loading, setLoading] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [savingReply, setSavingReply] = React.useState(false);
  const [sendingReply, setSendingReply] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [connectModalOpen, setConnectModalOpen] = React.useState(false);
  const [gmailInput, setGmailInput] = React.useState("");
  const [appPasswordInput, setAppPasswordInput] = React.useState("");
  const [showAppPassword, setShowAppPassword] = React.useState(false);
  const [syncOnConnect, setSyncOnConnect] = React.useState(true);
  const [connectingDirect, setConnectingDirect] = React.useState(false);
  const [connectModalError, setConnectModalError] = React.useState<
    string | null
  >(null);

  const loadEmails = React.useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== "ALL") params.set("category", categoryFilter);
      if (directionFilter !== "ALL") params.set("direction", directionFilter);
      if (unreadOnly) params.set("unreadOnly", "true");
      if (search.trim()) params.set("q", search.trim());
      params.set("limit", String(limit));

      const res = await apiRequest<{
        items: EmailRecord[];
        totalMatching?: number;
        stats: EmailStats;
        gmail: GmailStatus;
      }>(`/emails?${params.toString()}`);

      setEmails(res.items);
      setTotalMatching(res.totalMatching ?? res.items.length);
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
  }, [user, categoryFilter, directionFilter, unreadOnly, search, limit]);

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

  const openConnectModal = () => {
    setConnectModalError(null);
    setAppPasswordInput("");
    setShowAppPassword(false);
    if (!gmailInput && user?.email?.toLowerCase().endsWith("@gmail.com")) {
      setGmailInput(user.email);
    }
    setConnectModalOpen(true);
  };

  const handleDirectConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectModalError(null);
    setError(null);
    setBanner(null);
    setConnectingDirect(true);

    try {
      const res = await apiRequest<{
        gmail: GmailStatus;
        stats: EmailStats;
      }>("/emails/connect/app-password", {
        method: "POST",
        body: JSON.stringify({
          gmailAddress: gmailInput.trim(),
          appPassword: appPasswordInput.trim(),
        }),
      });

      setGmail(res.gmail);
      setStats(res.stats);
      setAppPasswordInput("");
      setConnectModalOpen(false);

      if (syncOnConnect) {
        setSyncing(true);
        try {
          const syncRes = await apiRequest<{
            syncedCount: number;
            skippedDuplicates: number;
            autoUpdatedApplications: number;
          }>("/emails/sync", {
            method: "POST",
            body: JSON.stringify({
              folder: syncFolder,
              maxResults: syncLimit,
            }),
          });
          setBanner(
            `Connected ${res.gmail.gmailAddress} and synced ${syncRes.syncedCount} emails (${syncRes.autoUpdatedApplications} application statuses updated).`
          );
        } catch (syncErr) {
          setBanner(
            `Connected ${res.gmail.gmailAddress} directly! Click Sync Gmail to fetch emails.`
          );
          setError(
            syncErr instanceof ApiError
              ? syncErr.message
              : "Connected Gmail, but initial inbox sync failed."
          );
        } finally {
          setSyncing(false);
        }
      } else {
        setBanner(
          `Connected ${res.gmail.gmailAddress} directly via encrypted App Password.`
        );
      }

      await Promise.all([loadEmails(), refreshUser()]);
    } catch (err) {
      setConnectModalError(
        err instanceof ApiError
          ? err.message
          : "Failed to connect Gmail with App Password."
      );
    } finally {
      setConnectingDirect(false);
    }
  };

  const handleConnectGmailOAuth = async () => {
    setConnectModalError(null);
    setError(null);
    try {
      const res = await apiRequest<{ authUrl: string }>("/emails/oauth/url");
      window.location.href = res.authUrl;
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to initiate Gmail OAuth 2.0.";
      setConnectModalError(msg);
      setError(msg);
    }
  };

  const handleDisconnectGmail = async () => {
    setError(null);
    try {
      await apiRequest("/emails/disconnect", { method: "DELETE" });
      setBanner("Disconnected Gmail account.");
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
        folder?: string;
      }>("/emails/sync", {
        method: "POST",
        body: JSON.stringify({
          folder: syncFolder,
          maxResults: syncLimit,
        }),
      });
      setBanner(
        `Synced ${res.syncedCount} emails from ${res.folder === "INBOX" ? "Inbox" : "All Mail"} (${res.skippedDuplicates} duplicates skipped, ${res.autoUpdatedApplications} application statuses updated).`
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
        description="Connect Gmail directly to detect interview invitations, assessments, confirmations, rejections, and offers."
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
                  <select
                    aria-label="Gmail sync folder"
                    value={syncFolder}
                    onChange={(e) =>
                      setSyncFolder(e.target.value as "ALL_MAIL" | "INBOX")
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="ALL_MAIL">All Mail</option>
                    <option value="INBOX">Inbox Only</option>
                  </select>
                  <select
                    aria-label="Gmail sync count"
                    value={syncLimit}
                    onChange={(e) => setSyncLimit(Number(e.target.value))}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value={50}>Last 50</option>
                    <option value={100}>Last 100</option>
                    <option value={200}>Last 200</option>
                  </select>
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
                <Button size="sm" onClick={openConnectModal}>
                  <Plug className="h-4 w-4" />
                  Connect Gmail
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
          {/* Gmail Connection & Security Status */}
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">
                      Gmail Plugin Connector
                    </span>
                    <Badge
                      variant={gmail?.connected ? "success" : "secondary"}
                    >
                      {gmail?.connected
                        ? gmail.authMethod === "APP_PASSWORD"
                          ? `Connected via Direct App Password (${gmail.gmailAddress ?? "Verified"})`
                          : `Connected via OAuth 2.0 (${gmail.gmailAddress ?? "Authorized"})`
                        : "Ready to Connect (No Google Cloud Setup Needed)"}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {gmail?.connected
                      ? `Mode: ${gmail.scope}. Credentials encrypted at rest (AES-256-GCM); replies are never sent without your approval.`
                      : "Connect directly with your Gmail address and a 16-character Google App Password to sync employer responses and send approved replies."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {gmail?.lastSyncedAt ? (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Last synced: {new Date(gmail.lastSyncedAt).toLocaleString()}
                  </span>
                ) : null}
                {!gmail?.connected ? (
                  <Button size="sm" variant="outline" onClick={openConnectModal}>
                    <Plug className="h-3.5 w-3.5" />
                    Connect Gmail
                  </Button>
                ) : null}
              </div>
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
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { key: "ALL", label: "All Mail" },
                      { key: "INBOUND", label: "Received" },
                      { key: "OUTBOUND", label: "Sent" },
                    ] as const
                  ).map((dir) => (
                    <Button
                      key={dir.key}
                      type="button"
                      size="sm"
                      variant={directionFilter === dir.key ? "default" : "outline"}
                      onClick={() => setDirectionFilter(dir.key)}
                    >
                      {dir.label}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant={unreadOnly ? "default" : "outline"}
                    onClick={() => setUnreadOnly((v) => !v)}
                  >
                    Unread Only ({stats.unreadCount})
                  </Button>
                </div>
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    Employer Correspondence
                  </CardTitle>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    Showing {emails.length} of {totalMatching}
                  </Badge>
                </div>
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
                    const meta = CATEGORY_META[item.category] ?? {
                      label: String(item.category).replace(/_/g, " "),
                      variant: "outline" as const,
                    };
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
                            {item.direction === "OUTBOUND" ? (
                              <Badge variant="outline" className="text-[10px]">
                                Sent
                              </Badge>
                            ) : item.replySent ? (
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
                {emails.length < totalMatching ? (
                  <div className="pt-2 text-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setLimit((prev) => prev + 100)}
                    >
                      Load More Emails ({totalMatching - emails.length} remaining)
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {/* Suggested Reply Review & Approval Studio */}
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="text-base">
                  {selectedEmail?.direction === "OUTBOUND"
                    ? "Sent Email Details"
                    : "Suggested Reply (Approval Required)"}
                </CardTitle>
                <CardDescription>
                  {selectedEmail
                    ? selectedEmail.direction === "OUTBOUND"
                      ? `Sent to ${selectedEmail.recipient} on ${new Date(selectedEmail.receivedAt).toLocaleString()}.`
                      : `Review and edit before approving send to ${selectedEmail.sender}.`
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
                      <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap text-muted-foreground">
                        {selectedEmail.bodyPreview}
                      </p>
                    </div>

                    {selectedEmail.direction === "INBOUND" ? (
                      <>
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
                            sending it from my connected Gmail account.
                          </span>
                        </label>
                      </>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-500">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          Sent outbound message from your connected Gmail account.
                        </span>
                      </div>
                    )}
                  </CardContent>

                  {selectedEmail.direction === "INBOUND" ? (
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
                  ) : null}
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

      {/* ChatGPT-style Direct Connect Gmail Modal */}
      <Dialog open={connectModalOpen} onOpenChange={setConnectModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <div className="mb-1 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border bg-primary/10 text-primary">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle>Connect Gmail</DialogTitle>
                <DialogDescription className="mt-0.5 text-xs">
                  Direct IMAP + SMTP plugin connection — no Google Cloud Console needed.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={(e) => void handleDirectConnectSubmit(e)} className="space-y-4">
            {connectModalError ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{connectModalError}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="connect-gmail-address">Gmail Address</Label>
              <Input
                id="connect-gmail-address"
                type="email"
                required
                autoComplete="email"
                placeholder="yourname@gmail.com"
                value={gmailInput}
                onChange={(e) => setGmailInput(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="connect-gmail-app-password">
                  Google App Password
                </Label>
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  Create App Password
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="connect-gmail-app-password"
                  type={showAppPassword ? "text" : "password"}
                  required
                  autoComplete="off"
                  placeholder="xxxx xxxx xxxx xxxx"
                  value={appPasswordInput}
                  onChange={(e) => setAppPasswordInput(e.target.value)}
                  className="pl-9 pr-9 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowAppPassword((v) => !v)}
                  aria-label={showAppPassword ? "Hide app password" : "Show app password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  {showAppPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">Quick 3-step setup:</p>
              <ol className="mt-1 list-inside list-decimal space-y-0.5">
                <li>
                  Ensure <strong>2-Step Verification</strong> is enabled in your Google Account.
                </li>
                <li>
                  Open{" "}
                  <a
                    href="https://myaccount.google.com/apppasswords"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    myaccount.google.com/apppasswords
                  </a>{" "}
                  and create an app named <strong>JobPilot AI</strong>.
                </li>
                <li>
                  Paste the 16-character password above. It is verified live and encrypted with AES-256-GCM.
                </li>
              </ol>
            </div>

            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={syncOnConnect}
                onChange={(e) => setSyncOnConnect(e.target.checked)}
                className="rounded border-input"
              />
              <span>Sync recent inbox messages immediately after connecting</span>
            </label>

            <DialogFooter className="gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConnectModalOpen(false)}
                disabled={connectingDirect}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  connectingDirect ||
                  !gmailInput.trim() ||
                  appPasswordInput.trim().length < 8
                }
              >
                {connectingDirect ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying IMAP & SMTP...
                  </>
                ) : (
                  <>
                    <Plug className="h-4 w-4" />
                    Verify & Connect Gmail
                  </>
                )}
              </Button>
            </DialogFooter>

            {gmail?.oauthConfigured ? (
              <div className="border-t pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  onClick={() => void handleConnectGmailOAuth()}
                >
                  Or connect using Google OAuth 2.0
                </Button>
              </div>
            ) : null}
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
