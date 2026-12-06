import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { env } from "../src/config/env";
import { createApp } from "../src/app";
import { AppError } from "../src/lib/errors";
import { prisma } from "../src/lib/prisma";
import {
  setAppPasswordTransportForTests,
  type SendSmtpReplyParams,
} from "../src/services/gmail/imap-smtp";

interface ApiJson<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

function toBase64Url(text: string): string {
  return Buffer.from(text, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

test("Gmail OAuth 2.0, email detection, application matching, status updates, and approved reply flow", async (t) => {
  const mockEmails = [
    {
      id: "gmail-msg-1",
      threadId: "thread-1",
      internalDate: String(Date.now() - 3600_000),
      from: "hr@razorpay.com",
      to: "alex.dev@gmail.com",
      subject: "Interview Invitation: Frontend Developer at Razorpay",
      body: "Hi, we would like to invite you to interview for the Frontend Developer role at Razorpay. Please share your availability for a technical round.",
    },
    {
      id: "gmail-msg-2",
      threadId: "thread-2",
      internalDate: String(Date.now() - 7200_000),
      from: "talent@meesho.com",
      to: "alex.dev@gmail.com",
      subject: "Meesho React.js Developer - Online Coding Assessment",
      body: "Hello, thanks for applying to Meesho for React.js Developer. Please complete this HackerRank online assessment within 48 hours.",
    },
    {
      id: "gmail-msg-3",
      threadId: "thread-3",
      internalDate: String(Date.now() - 10800_000),
      from: "jobs@cred.club",
      to: "alex.dev@gmail.com",
      subject: "Update on your Next.js Developer application at CRED",
      body: "Unfortunately we will not be moving forward with your Next.js Developer application at CRED as we selected other candidates.",
    },
    {
      id: "gmail-msg-4",
      threadId: "thread-4",
      internalDate: String(Date.now() - 14400_000),
      from: "no-reply@fampay.in",
      to: "alex.dev@gmail.com",
      subject: "Application Confirmation: Node.js Developer at FamPay",
      body: "Thank you for applying to the Node.js Developer role at FamPay. We have received your application.",
    },
  ];

  const sentPayloads: { raw?: string; threadId?: string }[] = [];

  const mockGoogleServer = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/oauth/token") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          access_token: "mock-plain-access-token-secret",
          refresh_token: "mock-plain-refresh-token-secret",
          expires_in: 3600,
          scope:
            "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
        })
      );
      return;
    }

    if (req.method === "GET" && req.url === "/gmail/v1/users/me/profile") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ emailAddress: "alex.dev@gmail.com" }));
      return;
    }

    if (
      req.method === "GET" &&
      req.url?.startsWith("/gmail/v1/users/me/messages?")
    ) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          messages: mockEmails.map((m) => ({ id: m.id, threadId: m.threadId })),
        })
      );
      return;
    }

    if (
      req.method === "GET" &&
      req.url?.startsWith("/gmail/v1/users/me/messages/")
    ) {
      const msgId = req.url.split("/").pop()?.split("?")[0];
      const found = mockEmails.find((m) => m.id === msgId);
      if (!found) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: found.id,
          threadId: found.threadId,
          internalDate: found.internalDate,
          snippet: found.body,
          payload: {
            headers: [
              { name: "From", value: found.from },
              { name: "To", value: found.to },
              { name: "Subject", value: found.subject },
            ],
            body: { data: toBase64Url(found.body) },
          },
        })
      );
      return;
    }

    if (
      req.method === "POST" &&
      req.url === "/gmail/v1/users/me/messages/send"
    ) {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        sentPayloads.push(JSON.parse(body) as { raw?: string; threadId?: string });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "sent-gmail-1", labelIds: ["SENT"] }));
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockGoogleServer.listen(0, resolve));
  const mockPort = (mockGoogleServer.address() as AddressInfo).port;

  // Override runtime env endpoints & OAuth test keys in-process
  const prevClientId = env.GOOGLE_CLIENT_ID;
  const prevClientSecret = env.GOOGLE_CLIENT_SECRET;
  const prevGmailBase = env.GMAIL_API_BASE;
  const prevTokenUrl = env.GOOGLE_OAUTH_TOKEN_URL;

  env.GOOGLE_CLIENT_ID = "test-google-client-id";
  env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
  env.GMAIL_API_BASE = `http://127.0.0.1:${mockPort}/gmail/v1`;
  env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${mockPort}/oauth/token`;

  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `gmail_e2e_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";
  let razorpayAppId = "";
  let meeshoAppId = "";
  let credAppId = "";
  let fampayAppId = "";

  async function request<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: ApiJson<T> }> {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as ApiJson<T>;
    return { status: res.status, body };
  }

  t.after(async () => {
    env.GOOGLE_CLIENT_ID = prevClientId;
    env.GOOGLE_CLIENT_SECRET = prevClientSecret;
    env.GMAIL_API_BASE = prevGmailBase;
    env.GOOGLE_OAUTH_TOKEN_URL = prevTokenUrl;

    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockGoogleServer.close(() => resolve()));
    await prisma.$disconnect();
  });

  await t.test("Register user and prepare 4 company applications", async () => {
    const reg = await request<{ user: { id: string }; token: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          fullName: "Alex Gmail Tester",
          email,
          password,
        }),
      }
    );
    assert.equal(reg.status, 201);
    userId = reg.body.data!.user.id;
    token = reg.body.data!.token;

    const specs = [
      {
        title: "Frontend Developer",
        companyName: "Razorpay",
        companyWebsite: "https://razorpay.com",
        location: "Bengaluru",
        confirmed: true,
      },
      {
        title: "React.js Developer",
        companyName: "Meesho",
        companyWebsite: "https://meesho.com",
        location: "Remote India",
        confirmed: true,
      },
      {
        title: "Next.js Developer",
        companyName: "CRED",
        companyWebsite: "https://cred.club",
        location: "Bengaluru",
        confirmed: true,
      },
      {
        title: "Node.js Developer",
        companyName: "FamPay",
        companyWebsite: "https://fampay.in",
        location: "Remote India",
        confirmed: false,
      },
    ];

    const appIds: string[] = [];
    for (const s of specs) {
      const jobRes = await request<{ id: string }>("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title: s.title,
          companyName: s.companyName,
          companyWebsite: s.companyWebsite,
          location: s.location,
        }),
      });
      assert.equal(jobRes.status, 201);

      const appRes = await request<{ id: string }>("/applications", {
        method: "POST",
        body: JSON.stringify({
          jobId: jobRes.body.data!.id,
          status: s.confirmed ? "APPLIED" : "READY_TO_APPLY",
          ...(s.confirmed ? { submissionConfirmed: true } : {}),
        }),
      });
      assert.equal(appRes.status, 201);
      appIds.push(appRes.body.data!.id);
    }

    [razorpayAppId, meeshoAppId, credAppId, fampayAppId] = appIds;
  });

  await t.test("OAuth 2.0 URL, callback token encryption, and status", async () => {
    const urlRes = await request<{ authUrl: string }>("/emails/oauth/url");
    assert.equal(urlRes.status, 200);
    const parsedUrl = new URL(urlRes.body.data!.authUrl);
    assert.equal(parsedUrl.searchParams.get("client_id"), "test-google-client-id");
    assert.ok(parsedUrl.searchParams.get("scope")?.includes("gmail.readonly"));
    assert.ok(parsedUrl.searchParams.get("scope")?.includes("gmail.send"));
    assert.equal(
      parsedUrl.searchParams.get("scope")?.includes("mail.google.com"),
      false
    );

    const state = parsedUrl.searchParams.get("state")!;
    const cbRes = await fetch(
      `${baseUrl}/emails/oauth/callback?code=mock-auth-code&state=${encodeURIComponent(state)}`,
      { redirect: "manual" }
    );
    assert.equal(cbRes.status, 302);
    assert.ok(cbRes.headers.get("location")?.includes("gmail=connected"));

    // Verify tokens are stored encrypted (never plaintext) in PostgreSQL
    const conn = await prisma.gmailConnection.findUnique({ where: { userId } });
    assert.ok(conn);
    assert.equal(conn!.gmailAddress, "alex.dev@gmail.com");
    assert.notEqual(conn!.encryptedAccessToken, "mock-plain-access-token-secret");
    assert.ok(conn!.encryptedAccessToken.includes(":"));

    const statusRes = await request<{
      gmail: { connected: boolean; gmailAddress: string };
    }>("/emails/status");
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data?.gmail.connected, true);
    assert.equal(statusRes.body.data?.gmail.gmailAddress, "alex.dev@gmail.com");
    assert.equal(
      JSON.stringify(statusRes.body).includes("mock-plain-access-token-secret"),
      false
    );
  });

  await t.test("Sync Gmail reads messages, categorizes, matches applications, and updates statuses", async () => {
    const syncRes = await request<{
      syncedCount: number;
      skippedDuplicates: number;
      autoUpdatedApplications: number;
      stats: {
        totalResponses: number;
        interviewInvitations: number;
        rejections: number;
        applicationConfirmations: number;
        assessments: number;
        unreadCount: number;
      };
    }>("/emails/sync", { method: "POST" });

    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.data?.syncedCount, 4);
    assert.equal(syncRes.body.data?.autoUpdatedApplications, 4);
    assert.equal(syncRes.body.data?.stats.totalResponses, 4);
    assert.equal(syncRes.body.data?.stats.interviewInvitations, 1);
    assert.equal(syncRes.body.data?.stats.assessments, 1);
    assert.equal(syncRes.body.data?.stats.rejections, 1);
    assert.equal(syncRes.body.data?.stats.applicationConfirmations, 1);
    assert.equal(syncRes.body.data?.stats.unreadCount, 4);

    // Second sync skips duplicates
    const sync2 = await request<{ syncedCount: number; skippedDuplicates: number }>(
      "/emails/sync",
      { method: "POST" }
    );
    assert.equal(sync2.status, 200);
    assert.equal(sync2.body.data?.syncedCount, 0);
    assert.equal(sync2.body.data?.skippedDuplicates, 4);

    // Verify matched application statuses were updated automatically
    const [razorpayApp, meeshoApp, credApp, fampayApp] = await Promise.all([
      prisma.application.findUnique({ where: { id: razorpayAppId } }),
      prisma.application.findUnique({ where: { id: meeshoAppId } }),
      prisma.application.findUnique({ where: { id: credAppId } }),
      prisma.application.findUnique({ where: { id: fampayAppId } }),
    ]);

    assert.equal(razorpayApp?.status, "INTERVIEW");
    assert.equal(meeshoApp?.status, "UNDER_REVIEW");
    assert.equal(credApp?.status, "REJECTED");
    assert.equal(fampayApp?.status, "APPLIED");
    assert.equal(fampayApp?.submissionConfirmed, true);
  });

  await t.test("Suggested replies require explicit approval before sending", async () => {
    const listRes = await request<{
      items: {
        id: string;
        category: string;
        suggestedReply: string;
        replyApproved: boolean;
        replySent: boolean;
      }[];
    }>("/emails?category=INTERVIEW_INVITATION");

    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data?.items.length, 1);
    const interviewEmail = listRes.body.data!.items[0];
    assert.equal(interviewEmail.replyApproved, false);
    assert.equal(interviewEmail.replySent, false);
    assert.ok(interviewEmail.suggestedReply.includes("Razorpay"));

    // Unapproved send must be rejected (400)
    const unapprovedSend = await request(
      `/emails/${interviewEmail.id}/send-reply`,
      {
        method: "POST",
        body: JSON.stringify({
          approved: false,
          replyText: "Trying to send without approval",
        }),
      }
    );
    assert.equal(unapprovedSend.status, 400);
    assert.equal(sentPayloads.length, 0);

    // User edits draft and explicitly approves send
    const editedReply = `${interviewEmail.suggestedReply}\n\nLooking forward to Tuesday at 2 PM IST.`;
    const sendRes = await request<{
      replyApproved: boolean;
      replySent: boolean;
    }>(`/emails/${interviewEmail.id}/send-reply`, {
      method: "POST",
      body: JSON.stringify({
        approved: true,
        replyText: editedReply,
      }),
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.body.data?.replyApproved, true);
    assert.equal(sendRes.body.data?.replySent, true);
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].threadId, "thread-1");

    // Disconnect OAuth cleanly
    const disc = await request("/emails/oauth/disconnect", {
      method: "DELETE",
    });
    assert.equal(disc.status, 200);
  });
});

test("Direct Connect with Gmail App Password (IMAP/SMTP), inbox sync, encryption, and approved SMTP reply", async (t) => {
  const smtpSent: SendSmtpReplyParams[] = [];

  setAppPasswordTransportForTests({
    async verifyCredentials({ gmailAddress, appPassword }) {
      if (
        gmailAddress !== "direct.tester@gmail.com" ||
        appPassword !== "abcdabcdabcdabcd"
      ) {
        throw new AppError(
          "Gmail rejected your email or App Password.",
          401,
          "GMAIL_APP_PASSWORD_INVALID"
        );
      }
    },
    async fetchRecentInboxMessages() {
      return [
        {
          externalMessageId: `<offer-${Date.now()}@postman.com>`,
          threadId: "<offer-thread-1@postman.com>",
          sender: "recruiting@postman.com",
          recipient: "direct.tester@gmail.com",
          subject: "Offer Letter: Full Stack Engineer at Postman",
          bodyPreview:
            "Congratulations! We are excited to extend an official Offer Letter for the Full Stack Engineer role at Postman.",
          receivedAt: new Date(),
        },
      ];
    },
    async sendReply(params) {
      smtpSent.push(params);
      return { messageId: "<sent-smtp-1@gmail.com>" };
    },
  });

  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const email = `gmail_direct_${Date.now()}@jobpilot.ai`;
  const password = "StrongPassword123!";
  let userId = "";
  let token = "";
  let postmanAppId = "";

  async function request<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: ApiJson<T> }> {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json()) as ApiJson<T>;
    return { status: res.status, body };
  }

  t.after(async () => {
    setAppPasswordTransportForTests(null);
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  const reg = await request<{ user: { id: string }; token: string }>(
    "/auth/register",
    {
      method: "POST",
      body: JSON.stringify({
        fullName: "Direct Gmail Tester",
        email,
        password,
      }),
    }
  );
  assert.equal(reg.status, 201);
  userId = reg.body.data!.user.id;
  token = reg.body.data!.token;

  const jobRes = await request<{ id: string }>("/jobs", {
    method: "POST",
    body: JSON.stringify({
      title: "Full Stack Engineer",
      companyName: "Postman",
      companyWebsite: "https://postman.com",
      location: "Bengaluru",
    }),
  });
  assert.equal(jobRes.status, 201);

  const appRes = await request<{ id: string }>("/applications", {
    method: "POST",
    body: JSON.stringify({
      jobId: jobRes.body.data!.id,
      status: "APPLIED",
      submissionConfirmed: true,
    }),
  });
  assert.equal(appRes.status, 201);
  postmanAppId = appRes.body.data!.id;

  // Reject wrong App Password without persisting connection
  const badConnect = await request("/emails/connect/app-password", {
    method: "POST",
    body: JSON.stringify({
      gmailAddress: "direct.tester@gmail.com",
      appPassword: "wrongpassword1234",
    }),
  });
  assert.equal(badConnect.status, 401);

  const connBefore = await prisma.gmailConnection.findUnique({
    where: { userId },
  });
  assert.equal(connBefore, null);

  // Connect with spaced 16-char Google App Password (normalized + encrypted)
  const goodConnect = await request<{
    gmail: {
      connected: boolean;
      authMethod: string;
      gmailAddress: string;
    };
  }>("/emails/connect/app-password", {
    method: "POST",
    body: JSON.stringify({
      gmailAddress: "Direct.Tester@gmail.com",
      appPassword: "abcd abcd abcd abcd",
    }),
  });
  assert.equal(goodConnect.status, 200);
  assert.equal(goodConnect.body.data?.gmail.connected, true);
  assert.equal(goodConnect.body.data?.gmail.authMethod, "APP_PASSWORD");
  assert.equal(
    goodConnect.body.data?.gmail.gmailAddress,
    "direct.tester@gmail.com"
  );

  // App Password must be encrypted at rest
  const savedConn = await prisma.gmailConnection.findUnique({
    where: { userId },
  });
  assert.ok(savedConn);
  assert.equal(savedConn.authMethod, "APP_PASSWORD");
  assert.notEqual(savedConn.encryptedAccessToken, "abcdabcdabcdabcd");
  assert.ok(!savedConn.encryptedAccessToken.includes("abcdabcd"));

  // Sync via IMAP mock transport -> detects Offer Letter & updates application to SELECTED
  const syncRes = await request<{
    syncedCount: number;
    autoUpdatedApplications: number;
    folder: string;
  }>("/emails/sync", {
    method: "POST",
    body: JSON.stringify({ folder: "ALL_MAIL", maxResults: 100 }),
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.body.data?.syncedCount, 1);
  assert.equal(syncRes.body.data?.autoUpdatedApplications, 1);
  assert.equal(syncRes.body.data?.folder, "ALL_MAIL");

  const updatedApp = await prisma.application.findUnique({
    where: { id: postmanAppId },
  });
  assert.equal(updatedApp?.status, "SELECTED");

  const listRes = await request<{
    items: { id: string; category: string }[];
    totalMatching: number;
  }>("/emails?category=OFFER_LETTER&direction=INBOUND&limit=100");
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data?.items.length, 1);
  assert.equal(listRes.body.data?.totalMatching, 1);
  const offerEmailId = listRes.body.data!.items[0].id;

  // Unapproved reply blocked
  const blockedReply = await request(`/emails/${offerEmailId}/send-reply`, {
    method: "POST",
    body: JSON.stringify({
      approved: false,
      replyText: "Accepting immediately!",
    }),
  });
  assert.equal(blockedReply.status, 400);
  assert.equal(smtpSent.length, 0);

  // Approved reply sent via SMTP
  const approvedReply = await request<{
    replyApproved: boolean;
    replySent: boolean;
  }>(`/emails/${offerEmailId}/send-reply`, {
    method: "POST",
    body: JSON.stringify({
      approved: true,
      replyText: "Thank you! I am thrilled to review the offer letter.",
    }),
  });
  assert.equal(approvedReply.status, 200);
  assert.equal(approvedReply.body.data?.replyApproved, true);
  assert.equal(approvedReply.body.data?.replySent, true);
  assert.equal(smtpSent.length, 1);
  assert.equal(smtpSent[0].gmailAddress, "direct.tester@gmail.com");
  assert.equal(smtpSent[0].appPassword, "abcdabcdabcdabcd");
  assert.equal(smtpSent[0].to, "recruiting@postman.com");

  // Disconnect cleanly
  const disc = await request("/emails/disconnect", { method: "DELETE" });
  assert.equal(disc.status, 200);
});
