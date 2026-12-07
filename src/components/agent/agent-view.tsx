"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  Bot,
  Brain,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Shield,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  XCircle,
} from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { ApiError, apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const SUGGESTED_COMMANDS = [
  "Automatically find new jobs and apply to eligible openings",
  "Find all React.js jobs worldwide posted today.",
  "Match all new jobs with my latest resume.",
  "Analyze my last 30 days of applications.",
  "Show all failed applications.",
  "Prepare follow-up emails for applications older than five days.",
];

interface StepOutcome {
  toolName: string;
  permissionTier: "READ" | "CONTROLLED_WRITE" | "EXTERNAL_SIDE_EFFECT";
  status: "COMPLETED" | "FAILED" | "BLOCKED";
  durationMs: number;
  error?: string;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: StepOutcome[] | null;
  createdAt: string;
}

interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  _count?: { messages: number; tasks: number };
}

interface AgentTaskItem {
  id: string;
  intent: string;
  prompt: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  stepsExecuted: number;
  durationMs?: number | null;
  createdAt: string;
  toolExecutions?: StepOutcome[];
}

interface AgentMemoryItem {
  id: string;
  key: string;
  category: string;
  value: string;
  updatedAt: string;
}

interface AgentToolItem {
  name: string;
  description: string;
  permissionTier: "READ" | "CONTROLLED_WRITE" | "EXTERNAL_SIDE_EFFECT";
}

interface AgentSettingsPayload {
  agentAutoExecuteExternal: boolean;
  agentMaxSteps: number;
  autoDiscoverJobs: boolean;
  autoApplyEnabled: boolean;
  requireApprovalBeforeApply?: boolean;
  minMatchScore: number;
}

type AgentTab =
  | "chat"
  | "companies"
  | "recruiters"
  | "tasks"
  | "memory"
  | "tools"
  | "settings";

function AgentViewInner() {
  const { user, isLoading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab") as AgentTab | null;
  const [tab, setTab] = React.useState<AgentTab>(urlTab ?? "chat");

  React.useEffect(() => {
    if (
      urlTab &&
      ["chat", "companies", "recruiters", "tasks", "memory", "tools", "settings"].includes(
        urlTab
      )
    ) {
      setTab(urlTab);
    }
  }, [urlTab]);

  const [conversations, setConversations] = React.useState<
    ConversationSummary[]
  >([]);
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatMessageItem[]>([]);
  const [tasks, setTasks] = React.useState<AgentTaskItem[]>([]);
  const [memories, setMemories] = React.useState<AgentMemoryItem[]>([]);
  const [tools, setTools] = React.useState<AgentToolItem[]>([]);
  const [agentSettings, setAgentSettings] =
    React.useState<AgentSettingsPayload | null>(null);

  const [prompt, setPrompt] = React.useState("");
  const [confirmExternal, setConfirmExternal] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [memKey, setMemKey] = React.useState("");
  const [memValue, setMemValue] = React.useState("");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadWorkspace = React.useCallback(async () => {
    if (!user) return;
    try {
      const [convRes, taskRes, memRes, toolRes, setRes] = await Promise.all([
        apiRequest<{ items: ConversationSummary[] }>("/agent/conversations"),
        apiRequest<{ items: AgentTaskItem[] }>("/agent/tasks"),
        apiRequest<{ items: AgentMemoryItem[] }>("/agent/memory"),
        apiRequest<{ tools: AgentToolItem[] }>("/agent/tools"),
        apiRequest<AgentSettingsPayload>("/agent/settings"),
      ]);
      setConversations(convRes.items);
      setTasks(taskRes.items);
      setMemories(memRes.items);
      setTools(toolRes.tools);
      setAgentSettings(setRes);
    } catch {
      // Non-fatal
    }
  }, [user]);

  React.useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const loadConversationMessages = async (convId: string) => {
    setActiveConvId(convId);
    try {
      const data = await apiRequest<{ messages: ChatMessageItem[] }>(
        `/agent/conversations/${convId}`
      );
      setMessages(data.messages);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load conversation."
      );
    }
  };

  const handleSend = async (
    textOverride?: string,
    forceConfirmExternal?: boolean
  ) => {
    const text = (textOverride ?? prompt).trim();
    if (!text || !user) return;
    setSending(true);
    setError(null);
    setNotice(null);

    const optimisticMsg: ChatMessageItem = {
      id: `tmp-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    if (!textOverride) setPrompt("");

    try {
      const report = await apiRequest<{
        taskId: string;
        conversationId: string;
        intent: string;
        status: string;
        summary: string;
        steps: StepOutcome[];
        durationMs: number;
      }>("/agent/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          ...(activeConvId ? { conversationId: activeConvId } : {}),
          confirmExternal: forceConfirmExternal ?? confirmExternal,
        }),
      });

      setActiveConvId(report.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          role: "assistant",
          content: report.summary,
          toolCalls: report.steps,
          createdAt: new Date().toISOString(),
        },
      ]);
      await loadWorkspace();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Agent execution failed."
      );
    } finally {
      setSending(false);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await apiRequest(`/agent/conversations/${id}`, { method: "DELETE" });
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed.");
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memValue.trim()) return;
    try {
      await apiRequest("/agent/memory", {
        method: "PUT",
        body: JSON.stringify({
          key: memKey.trim(),
          value: memValue.trim(),
          category: "PREFERENCE",
        }),
      });
      setMemKey("");
      setMemValue("");
      setNotice("Agent memory saved.");
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save memory.");
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await apiRequest(`/agent/memory/${id}`, { method: "DELETE" });
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete.");
    }
  };

  const handleSaveAgentSettings = async (
    patch: Partial<AgentSettingsPayload>
  ) => {
    try {
      const updated = await apiRequest<AgentSettingsPayload>("/agent/settings", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setAgentSettings(updated);
      setNotice("Agent permissions updated.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update settings."
      );
    }
  };

  const latestTask = tasks[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Central AI Agent"
        description="Autonomous orchestrator managing job discovery, web search, resume matching, applications, follow-ups, Gmail sync, and system health."
        actions={
          user ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveConvId(null);
                setMessages([]);
              }}
            >
              <Plus className="h-4 w-4" />
              New Session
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
          icon={Bot}
          title="Sign in to launch Central AI Agent"
          description="Give natural language instructions to search jobs, match your resume, manage applications, and monitor workers."
          action={
            <Button size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            {[
              { id: "chat" as const, label: "Agent Chat", icon: MessageSquare },
              { id: "companies" as const, label: "Company Intelligence", icon: Building2 },
              { id: "recruiters" as const, label: "Recruiter Finder", icon: Users },
              { id: "tasks" as const, label: "Task History", icon: Activity },
              { id: "memory" as const, label: "Agent Memory", icon: Brain },
              { id: "tools" as const, label: "Tools & Permissions", icon: Wrench },
              { id: "settings" as const, label: "Agent Settings", icon: Settings2 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={tab === item.id ? "default" : "outline"}
                  onClick={() => setTab(item.id)}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Button>
              );
            })}
          </div>

          {tab === "chat" ? (
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-12">
              {/* Conversations Sidebar */}
              <Card className="order-3 lg:order-1 lg:col-span-3">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Sessions</CardTitle>
                  <CardDescription className="text-xs">
                    Persistent agent conversations
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {conversations.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No sessions yet. Send a command to start.
                    </p>
                  ) : (
                    conversations.map((c) => (
                      <div
                        key={c.id}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                          activeConvId === c.id
                            ? "border-primary bg-primary/10 text-foreground"
                            : "bg-muted/20 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => void loadConversationMessages(c.id)}
                          className="min-w-0 flex-1 truncate text-left font-medium"
                        >
                          {c.title}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete session"
                          onClick={() => void handleDeleteConversation(c.id)}
                          className="shrink-0 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* Main Chat Panel */}
              <Card className="order-1 lg:order-2 lg:col-span-6">
                <CardHeader className="border-b pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-primary" />
                      <CardTitle className="text-base">
                        Autonomous Command Center
                      </CardTitle>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          agentSettings?.agentAutoExecuteExternal &&
                          agentSettings?.autoApplyEnabled
                            ? "default"
                            : "outline"
                        }
                        disabled={sending || !agentSettings}
                        onClick={() => {
                          const next = !(
                            agentSettings?.agentAutoExecuteExternal &&
                            agentSettings?.autoApplyEnabled
                          );
                          void handleSaveAgentSettings({
                            agentAutoExecuteExternal: next,
                            autoDiscoverJobs: next,
                            autoApplyEnabled: next,
                            requireApprovalBeforeApply: !next,
                          } as Partial<AgentSettingsPayload>);
                        }}
                        className="h-7 gap-1.5 text-[11px]"
                      >
                        <Shield className="h-3 w-3" />
                        {agentSettings?.agentAutoExecuteExternal &&
                        agentSettings?.autoApplyEnabled
                          ? "Autonomous: ON"
                          : "Enable Autonomous"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={sending}
                        onClick={() =>
                          void handleSend(
                            "Automatically find new jobs and apply to eligible openings",
                            true
                          )
                        }
                        className="h-7 gap-1.5 text-[11px]"
                      >
                        <Sparkles className="h-3 w-3 text-primary" />
                        Find &amp; Auto-Apply
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 p-4">
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_COMMANDS.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSend(cmd)}
                        className="rounded-md border bg-muted/30 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                      >
                        <Sparkles className="mr-1 inline h-3 w-3 text-primary" />
                        {cmd}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-[420px] min-h-[260px] space-y-3 overflow-y-auto rounded-lg border bg-muted/15 p-3">
                    {messages.length === 0 ? (
                      <div className="flex h-52 flex-col items-center justify-center text-center text-xs text-muted-foreground">
                        <Bot className="mb-2 h-8 w-8 text-primary/60" />
                        Ask the Central AI Agent to discover jobs, match your
                        resume, analyze applications, or monitor workers.
                      </div>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={cn(
                            "rounded-lg border p-3 text-xs",
                            m.role === "user"
                              ? "ml-8 border-primary/30 bg-primary/10"
                              : "mr-4 bg-card"
                          )}
                        >
                          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {m.role === "user" ? "You" : "JobPilot Agent"}
                          </p>
                          <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                            {m.content}
                          </p>
                          {m.toolCalls && m.toolCalls.length > 0 ? (
                            <div className="mt-2 space-y-2 border-t pt-2">
                              <div className="flex flex-wrap gap-1.5">
                                {m.toolCalls.map((tc, i) => (
                                  <Badge
                                    key={`${tc.toolName}-${i}`}
                                    variant={
                                      tc.status === "COMPLETED"
                                        ? "success"
                                        : tc.status === "BLOCKED"
                                        ? "warning"
                                        : "destructive"
                                    }
                                    className="text-[10px]"
                                  >
                                    {tc.toolName} · {tc.status} ({tc.durationMs}ms)
                                  </Badge>
                                ))}
                              </div>
                              {m.toolCalls.some((tc) => tc.status === "BLOCKED") ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px]">
                                  <span className="font-medium text-foreground">
                                    External action requires your approval before execution.
                                  </span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={sending}
                                    onClick={() => {
                                      const prevUserMsg = [...messages]
                                        .reverse()
                                        .find((msg) => msg.role === "user");
                                      if (prevUserMsg) {
                                        void handleSend(prevUserMsg.content, true);
                                      }
                                    }}
                                    className="h-7 px-2.5 text-[11px]"
                                  >
                                    <Shield className="mr-1 h-3 w-3" />
                                    Approve &amp; Execute
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSend();
                    }}
                    className="space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        placeholder="Give an instruction (e.g. Find React.js remote jobs posted today)..."
                        disabled={sending}
                      />
                      <Button type="submit" disabled={sending || !prompt.trim()}>
                        {sending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={confirmExternal}
                        onChange={(e) => setConfirmExternal(e.target.checked)}
                      />
                      Authorize external side effects for this command (submit
                      applications / start or stop automation)
                    </label>
                  </form>
                </CardContent>
              </Card>

              {/* Live Agent Activity Panel */}
              <Card className="order-2 lg:order-3 lg:col-span-3">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Activity className="h-4 w-4 text-primary" />
                    Live Agent Activity
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  {latestTask ? (
                    <>
                      <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            {latestTask.intent.replace(/_/g, " ")}
                          </span>
                          <Badge
                            variant={
                              latestTask.status === "COMPLETED"
                                ? "success"
                                : latestTask.status === "CANCELLED"
                                ? "warning"
                                : "secondary"
                            }
                            className="text-[10px]"
                          >
                            {latestTask.status}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {latestTask.prompt}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          Steps: {latestTask.stepsExecuted} · Duration:{" "}
                          {latestTask.durationMs ?? 0}ms
                        </p>
                      </div>

                      <div className="flex gap-2">
                        {latestTask.status === "RUNNING" ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="w-full"
                            onClick={() =>
                              void apiRequest(
                                `/agent/tasks/${latestTask.id}/cancel`,
                                { method: "POST" }
                              ).then(loadWorkspace)
                            }
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            onClick={() =>
                              void apiRequest(
                                `/agent/tasks/${latestTask.id}/retry`,
                                {
                                  method: "POST",
                                  body: JSON.stringify({ confirmExternal }),
                                }
                              ).then(loadWorkspace)
                            }
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Retry Last Task
                          </Button>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-muted-foreground">
                      No tasks executed yet.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {tab === "tasks" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Agent Task History</CardTitle>
                <CardDescription>
                  Audit log of multi-step plans and tool executions.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {tasks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No tasks recorded yet.
                  </p>
                ) : (
                  tasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{task.intent}</Badge>
                          <Badge
                            variant={
                              task.status === "COMPLETED"
                                ? "success"
                                : task.status === "FAILED"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {task.status}
                          </Badge>
                        </div>
                        <p className="font-medium text-foreground">
                          {task.prompt}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Clock className="h-3.5 w-3.5" />
                        <span>{task.durationMs ?? 0}ms</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ) : null}

          {tab === "memory" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Persistent Agent Memory
                </CardTitle>
                <CardDescription>
                  Preferences and summaries remembered across sessions (no
                  secrets/tokens stored).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  onSubmit={handleAddMemory}
                  className="grid gap-3 sm:grid-cols-3"
                >
                  <Input
                    value={memKey}
                    onChange={(e) => setMemKey(e.target.value)}
                    placeholder="Key (e.g. target_stack)"
                  />
                  <Input
                    value={memValue}
                    onChange={(e) => setMemValue(e.target.value)}
                    placeholder="Value (e.g. React, Next.js, Node.js)"
                  />
                  <Button type="submit">Save Memory</Button>
                </form>

                <div className="space-y-2">
                  {memories.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-foreground">
                          {m.key}:
                        </span>{" "}
                        <span className="text-muted-foreground">{m.value}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDeleteMemory(m.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {tab === "tools" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Allowlisted Tool Registry & Permission Tiers
                </CardTitle>
                <CardDescription>
                  Every tool is Zod-validated and isolated to your user account.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tools.map((t) => (
                  <div key={t.name} className="rounded-lg border p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-foreground">
                        {t.name}
                      </span>
                      <Badge
                        variant={
                          t.permissionTier === "EXTERNAL_SIDE_EFFECT"
                            ? "warning"
                            : t.permissionTier === "CONTROLLED_WRITE"
                            ? "info"
                            : "secondary"
                        }
                        className="text-[10px]"
                      >
                        <Shield className="mr-1 h-2.5 w-2.5" />
                        {t.permissionTier}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">{t.description}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {tab === "companies" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-4 w-4 text-primary" />
                  Company Intelligence
                </CardTitle>
                <CardDescription>
                  Research hiring companies, open roles, and recent engineering activity using the AI Agent.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    "Analyze companies with active openings in my workspace",
                    "Find companies hiring React.js and Node.js developers",
                  ].map((q) => (
                    <Button
                      key={q}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={sending}
                      onClick={() => {
                        setTab("chat");
                        void handleSend(q);
                      }}
                    >
                      <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                      {q}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {tab === "recruiters" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="h-4 w-4 text-primary" />
                  Recruiter Finder &amp; Outreach
                </CardTitle>
                <CardDescription>
                  Discover public recruiter contacts for companies you applied to and draft personalized outreach.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    "Find recruiters for the companies where I applied",
                    "Prepare follow-up emails for applications older than five days",
                  ].map((q) => (
                    <Button
                      key={q}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={sending}
                      onClick={() => {
                        setTab("chat");
                        void handleSend(q);
                      }}
                    >
                      <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                      {q}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {tab === "settings" && agentSettings ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Agent Execution Permissions & Limits
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label htmlFor="agent-ext">
                      Allow Autonomous External Side Effects
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Permits the agent to submit applications, retry failures,
                      or start/stop sync without per-message confirmation.
                    </p>
                  </div>
                  <Switch
                    id="agent-ext"
                    checked={agentSettings.agentAutoExecuteExternal}
                    onCheckedChange={(checked) =>
                      void handleSaveAgentSettings({
                        agentAutoExecuteExternal: checked,
                      })
                    }
                  />
                </div>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

export function AgentView() {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-16 animate-pulse rounded-xl bg-muted/50" />
          <div className="h-96 animate-pulse rounded-xl bg-muted/40" />
        </div>
      }
    >
      <AgentViewInner />
    </React.Suspense>
  );
}
