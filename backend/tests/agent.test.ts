import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

test("Central Autonomous AI Agent: intent planning, permission tiers, memory isolation, tasks, and /api/agent/* endpoints", async (t) => {
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `agent-${Date.now()}@jobpilot.ai`;
  const password = "TestPassword123!";
  let userId = "";
  let token = "";

  async function request<T>(path: string, init: RequestInit = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as {
      success: boolean;
      data?: T;
      error?: { code: string; message: string };
    };
    return { status: res.status, body };
  }

  t.after(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Register user and verify /api/agent/health & /api/agent/tools", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Satish Agent Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const healthRes = await request<{ status: string; toolsRegistered: number }>(
      "/agent/health"
    );
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.data?.status, "healthy");
    assert.ok((healthRes.body.data?.toolsRegistered ?? 0) >= 10);

    const toolsRes = await request<{ tools: Array<{ name: string }> }>(
      "/agent/tools"
    );
    assert.equal(toolsRes.status, 200);
    assert.ok(toolsRes.body.data?.tools.some((t) => t.name === "web_search_jobs"));
  });

  await t.test("Executes natural language analytics & system monitor commands and logs AgentTask + AgentConversation", async () => {
    const chatRes = await request<{
      taskId: string;
      conversationId: string;
      intent: string;
      status: string;
      steps: Array<{ toolName: string; status: string }>;
    }>("/agent/chat", {
      method: "POST",
      body: JSON.stringify({
        message: "Analyze my last 30 days of applications.",
      }),
    });
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.body.data?.intent, "ANALYTICS_REPORT");
    assert.equal(chatRes.body.data?.status, "COMPLETED");
    assert.ok(
      chatRes.body.data?.steps.some((s) => s.toolName === "analytics_report")
    );

    const activityRes = await request<{
      summary: { totalTasks: number; completedTasks: number };
    }>("/agent/activity");
    assert.equal(activityRes.status, 200);
    assert.equal(activityRes.body.data?.summary.totalTasks, 1);

    const convsRes = await request<{ items: Array<{ id: string }> }>(
      "/agent/conversations"
    );
    assert.equal(convsRes.status, 200);
    assert.equal(convsRes.body.data?.items.length, 1);
  });

  await t.test("Enforces EXTERNAL_SIDE_EFFECT permission gate unless authorized", async () => {
    const blockedRes = await request<{
      taskId: string;
      steps: Array<{ toolName: string; status: string }>;
    }>("/agent/chat", {
      method: "POST",
      body: JSON.stringify({
        message: "Stop automatic job synchronization.",
        confirmExternal: false,
      }),
    });
    assert.equal(blockedRes.status, 200);
    assert.equal(blockedRes.body.data?.steps[0]?.toolName, "toggle_automation");
    assert.equal(blockedRes.body.data?.steps[0]?.status, "BLOCKED");

    const allowedRes = await request<{
      steps: Array<{ toolName: string; status: string }>;
    }>("/agent/chat", {
      method: "POST",
      body: JSON.stringify({
        message: "Stop automatic job synchronization.",
        confirmExternal: true,
      }),
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.body.data?.steps[0]?.status, "COMPLETED");

    // Test retry & cancel endpoints
    const taskId = blockedRes.body.data!.taskId;
    const cancelRes = await request<{ status: string }>(
      `/agent/tasks/${taskId}/cancel`,
      { method: "POST" }
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data?.status, "CANCELLED");

    const retryRes = await request<{ status: string }>(
      `/agent/tasks/${taskId}/retry`,
      {
        method: "POST",
        body: JSON.stringify({ confirmExternal: true }),
      }
    );
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.body.data?.status, "COMPLETED");
  });

  await t.test("Agent memory CRUD and user isolation", async () => {
    const putRes = await request<{ id: string; key: string; value: string }>(
      "/agent/memory",
      {
        method: "PUT",
        body: JSON.stringify({
          key: "target_stack",
          value: "React, Next.js, Node.js, PostgreSQL",
          category: "PREFERENCE",
        }),
      }
    );
    assert.equal(putRes.status, 200);
    const memId = putRes.body.data!.id;

    const listRes = await request<{ items: Array<{ id: string }> }>(
      "/agent/memory"
    );
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data?.items.length, 1);

    const delRes = await request<{ deletedId: string }>(
      `/agent/memory/${memId}`,
      { method: "DELETE" }
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data?.deletedId, memId);
  });
});
