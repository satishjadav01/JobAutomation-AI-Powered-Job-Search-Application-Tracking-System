import { ApplicationStatus, EmailCategory, EmailDirection } from "@prisma/client";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { decryptSecret, encryptSecret } from "../../lib/crypto";
import { AppError, BadRequestError, NotFoundError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import {
  classifyEmployerEmail,
  extractInterviewDetails,
  generateSuggestedReply,
  matchEmailToApplication,
} from "./email-classifier";
import {
  getAppPasswordTransport,
  normalizeAppPassword,
  type EmailAttachmentPayload,
  type SyncMailboxFolder,
} from "./imap-smtp";

const GMAIL_MIN_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
];

const CONFIDENT_MATCH_THRESHOLD = 0.7;

export interface GmailStatusSummary {
  oauthConfigured: boolean;
  appPasswordSupported: boolean;
  connected: boolean;
  authMethod: "OAUTH" | "APP_PASSWORD" | null;
  gmailAddress: string | null;
  scope: string | null;
  lastSyncedAt: Date | null;
  reason?: string;
}

export interface EmailDashboardStats {
  totalResponses: number;
  interviewInvitations: number;
  rejections: number;
  applicationConfirmations: number;
  assessments: number;
  offerLetters: number;
  pendingResponses: number;
  unreadCount: number;
}

function isOAuthConfigured(): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export async function getGmailOAuthStatus(
  userId: string
): Promise<GmailStatusSummary> {
  const connection = await prisma.gmailConnection.findUnique({
    where: { userId },
    select: {
      authMethod: true,
      gmailAddress: true,
      scope: true,
      lastSyncedAt: true,
    },
  });

  const oauthConfigured = isOAuthConfigured();
  const authMethod = connection
    ? connection.authMethod === "APP_PASSWORD"
      ? "APP_PASSWORD"
      : "OAUTH"
    : null;

  return {
    oauthConfigured,
    appPasswordSupported: true,
    connected: Boolean(connection),
    authMethod,
    gmailAddress: connection?.gmailAddress ?? null,
    scope: connection?.scope ?? null,
    lastSyncedAt: connection?.lastSyncedAt ?? null,
    ...(oauthConfigured
      ? {}
      : {
          reason:
            "OAuth credentials are not set in backend/.env — use Direct Connect with a Gmail App Password (no Google Cloud Console needed).",
        }),
  };
}

export function buildGmailAuthUrl(userId: string): string {
  if (!isOAuthConfigured()) {
    throw new AppError(
      "Gmail OAuth 2.0 credentials (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) are not configured in backend/.env.",
      503,
      "GMAIL_OAUTH_UNCONFIGURED"
    );
  }

  const state = jwt.sign(
    { sub: userId, purpose: "gmail_oauth" },
    env.JWT_SECRET,
    { expiresIn: "10m" }
  );

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: GMAIL_MIN_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function handleGmailOAuthCallback(params: {
  code: string;
  state: string;
}): Promise<{ userId: string; gmailAddress: string | null }> {
  if (!isOAuthConfigured()) {
    throw new AppError(
      "Gmail OAuth 2.0 credentials are not configured.",
      503,
      "GMAIL_OAUTH_UNCONFIGURED"
    );
  }

  let userId = "";
  try {
    const decoded = jwt.verify(params.state, env.JWT_SECRET) as {
      sub?: string;
      purpose?: string;
    };
    if (!decoded.sub || decoded.purpose !== "gmail_oauth") {
      throw new Error("Invalid OAuth state");
    }
    userId = decoded.sub;
  } catch {
    throw new BadRequestError("Invalid or expired Gmail OAuth state token");
  }

  const tokenRes = await fetch(env.GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const errBody = await tokenRes.text().catch(() => "");
    throw new AppError(
      `Failed to exchange Google OAuth code (HTTP ${tokenRes.status}): ${errBody.slice(0, 200)}`,
      502,
      "GMAIL_OAUTH_EXCHANGE_FAILED"
    );
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  let gmailAddress: string | null = null;
  try {
    const profileRes = await fetch(`${env.GMAIL_API_BASE}/users/me/profile`, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (profileRes.ok) {
      const profileJson = (await profileRes.json()) as {
        emailAddress?: string;
      };
      gmailAddress = profileJson.emailAddress ?? null;
    }
  } catch {
    // Non-fatal if profile read fails
  }

  const expiresAt = tokenJson.expires_in
    ? new Date(Date.now() + tokenJson.expires_in * 1000)
    : null;

  const existing = await prisma.gmailConnection.findUnique({
    where: { userId },
    select: { encryptedRefreshToken: true },
  });

  await prisma.gmailConnection.upsert({
    where: { userId },
    update: {
      authMethod: "OAUTH",
      gmailAddress,
      encryptedAccessToken: encryptSecret(tokenJson.access_token),
      ...(tokenJson.refresh_token
        ? { encryptedRefreshToken: encryptSecret(tokenJson.refresh_token) }
        : existing?.encryptedRefreshToken
          ? {}
          : {}),
      scope: tokenJson.scope ?? GMAIL_MIN_SCOPES.join(" "),
      expiresAt,
    },
    create: {
      userId,
      authMethod: "OAUTH",
      gmailAddress,
      encryptedAccessToken: encryptSecret(tokenJson.access_token),
      encryptedRefreshToken: tokenJson.refresh_token
        ? encryptSecret(tokenJson.refresh_token)
        : null,
      scope: tokenJson.scope ?? GMAIL_MIN_SCOPES.join(" "),
      expiresAt,
    },
  });

  await prisma.notification.create({
    data: {
      userId,
      title: "Gmail connected via OAuth 2.0",
      description: gmailAddress
        ? `Authorized read-only & approved-reply access for ${gmailAddress}.`
        : "Authorized Gmail OAuth 2.0 connection.",
      href: "/emails",
    },
  });

  return { userId, gmailAddress };
}

export async function connectGmailWithAppPassword(params: {
  userId: string;
  gmailAddress: string;
  appPassword: string;
}): Promise<{ userId: string; gmailAddress: string; authMethod: "APP_PASSWORD" }> {
  const normalizedAddress = params.gmailAddress.trim().toLowerCase();
  const cleanPassword = normalizeAppPassword(params.appPassword);

  if (cleanPassword.length < 8) {
    throw new BadRequestError(
      "Enter a valid 16-character Google App Password."
    );
  }

  await getAppPasswordTransport().verifyCredentials({
    gmailAddress: normalizedAddress,
    appPassword: cleanPassword,
  });

  const encrypted = encryptSecret(cleanPassword);

  await prisma.gmailConnection.upsert({
    where: { userId: params.userId },
    update: {
      authMethod: "APP_PASSWORD",
      gmailAddress: normalizedAddress,
      encryptedAccessToken: encrypted,
      encryptedRefreshToken: null,
      scope: "IMAP + SMTP (App Password)",
      expiresAt: null,
    },
    create: {
      userId: params.userId,
      authMethod: "APP_PASSWORD",
      gmailAddress: normalizedAddress,
      encryptedAccessToken: encrypted,
      encryptedRefreshToken: null,
      scope: "IMAP + SMTP (App Password)",
      expiresAt: null,
    },
  });

  await prisma.notification.create({
    data: {
      userId: params.userId,
      title: "Gmail connected directly (App Password)",
      description: `Connected ${normalizedAddress} via encrypted IMAP/SMTP for inbox sync and approved replies.`,
      href: "/emails",
    },
  });

  return {
    userId: params.userId,
    gmailAddress: normalizedAddress,
    authMethod: "APP_PASSWORD",
  };
}

async function getValidGmailAccessToken(userId: string): Promise<{
  accessToken: string;
  gmailAddress: string | null;
}> {
  const connection = await prisma.gmailConnection.findUnique({
    where: { userId },
  });
  if (!connection) {
    throw new AppError(
      "Gmail is not connected. Connect your Gmail account using OAuth 2.0 first.",
      400,
      "GMAIL_NOT_CONNECTED"
    );
  }

  const needsRefresh =
    connection.expiresAt &&
    connection.expiresAt.getTime() - Date.now() < 60 * 1000;

  if (!needsRefresh) {
    return {
      accessToken: decryptSecret(connection.encryptedAccessToken),
      gmailAddress: connection.gmailAddress,
    };
  }

  if (!connection.encryptedRefreshToken || !isOAuthConfigured()) {
    return {
      accessToken: decryptSecret(connection.encryptedAccessToken),
      gmailAddress: connection.gmailAddress,
    };
  }

  const refreshToken = decryptSecret(connection.encryptedRefreshToken);
  const refreshRes = await fetch(env.GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!refreshRes.ok) {
    throw new AppError(
      "Gmail access token expired and refresh failed. Please reconnect Gmail.",
      401,
      "GMAIL_TOKEN_EXPIRED"
    );
  }

  const refreshJson = (await refreshRes.json()) as {
    access_token: string;
    expires_in?: number;
  };

  await prisma.gmailConnection.update({
    where: { userId },
    data: {
      encryptedAccessToken: encryptSecret(refreshJson.access_token),
      expiresAt: refreshJson.expires_in
        ? new Date(Date.now() + refreshJson.expires_in * 1000)
        : null,
    },
  });

  return {
    accessToken: refreshJson.access_token,
    gmailAddress: connection.gmailAddress,
  };
}

function decodeBase64Url(input: string | undefined): string {
  if (!input) return "";
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

interface GmailMessagePayload {
  id: string;
  threadId?: string;
  internalDate?: string;
  snippet?: string;
  payload?: {
    headers?: { name: string; value: string }[];
    body?: { data?: string };
    parts?: { mimeType?: string; body?: { data?: string } }[];
  };
}

function extractBodyText(msg: GmailMessagePayload): string {
  const plainPart = msg.payload?.parts?.find(
    (p) => p.mimeType === "text/plain" && p.body?.data
  );
  if (plainPart?.body?.data) {
    return decodeBase64Url(plainPart.body.data).slice(0, 3500);
  }
  if (msg.payload?.body?.data) {
    return decodeBase64Url(msg.payload.body.data).slice(0, 3500);
  }
  return msg.snippet ?? "";
}

export async function processAndStoreInboundEmail(params: {
  userId: string;
  externalMessageId?: string;
  threadId?: string;
  sender: string;
  recipient: string;
  subject: string;
  bodyPreview: string;
  receivedAt?: Date;
  explicitApplicationId?: string;
}) {
  if (params.externalMessageId) {
    const existing = await prisma.emailMessage.findFirst({
      where: {
        userId: params.userId,
        externalMessageId: params.externalMessageId,
      },
    });
    if (existing) {
      return { email: existing, duplicate: true, statusUpdated: false };
    }
  }

  const [user, applications] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.userId },
      select: { fullName: true },
    }),
    prisma.application.findMany({
      where: { userId: params.userId },
      include: {
        job: {
          include: {
            company: { select: { name: true, website: true } },
          },
        },
      },
    }),
  ]);

  const classification = classifyEmployerEmail({
    sender: params.sender,
    subject: params.subject,
    body: params.bodyPreview,
  });

  let matchedApp = params.explicitApplicationId
    ? applications.find((a) => a.id === params.explicitApplicationId) ?? null
    : null;

  let confidence = matchedApp ? 1.0 : 0;
  if (!matchedApp) {
    const match = matchEmailToApplication(
      {
        sender: params.sender,
        subject: params.subject,
        body: params.bodyPreview,
      },
      applications
    );
    if (match.applicationId) {
      matchedApp =
        applications.find((a) => a.id === match.applicationId) ?? null;
      confidence = match.confidence;
    }
  }

  const matchedCompany = matchedApp
    ? (matchedApp.companyName ?? matchedApp.job.company.name)
    : null;
  const matchedTitle = matchedApp
    ? (matchedApp.jobTitle ?? matchedApp.job.title)
    : null;

  const shouldAutoUpdate = Boolean(
    matchedApp &&
      confidence >= CONFIDENT_MATCH_THRESHOLD &&
      classification.targetStatus !== null
  );

  const suggestedReply = generateSuggestedReply({
    candidateName: user?.fullName ?? "Candidate",
    category: classification.category,
    companyName: matchedCompany,
    jobTitle: matchedTitle,
    subject: params.subject,
  });

  const result = await prisma.$transaction(async (tx) => {
    const email = await tx.emailMessage.create({
      data: {
        userId: params.userId,
        applicationId: matchedApp?.id,
        externalMessageId: params.externalMessageId,
        threadId: params.threadId,
        sender: params.sender,
        recipient: params.recipient,
        subject: params.subject,
        bodyPreview: params.bodyPreview.slice(0, 4000),
        direction: EmailDirection.INBOUND,
        category: classification.category,
        matchConfidence: matchedApp ? confidence : null,
        autoUpdatedStatus: shouldAutoUpdate,
        suggestedReply,
        replyApproved: false,
        replySent: false,
        isRead: false,
        receivedAt: params.receivedAt ?? new Date(),
      },
      include: {
        application: {
          include: { job: { include: { company: true } } },
        },
      },
    });

    let statusUpdated = false;
    if (shouldAutoUpdate && matchedApp && classification.targetStatus) {
      const nextStatus =
        classification.category === EmailCategory.APPLICATION_CONFIRMATION &&
        (matchedApp.status === ApplicationStatus.INTERVIEW ||
          matchedApp.status === ApplicationStatus.SELECTED ||
          matchedApp.status === ApplicationStatus.UNDER_REVIEW)
          ? matchedApp.status
          : classification.targetStatus;

      await tx.application.update({
        where: { id: matchedApp.id },
        data: {
          status: nextStatus,
          employerResponse: classification.employerResponseSummary,
          ...(classification.category === EmailCategory.APPLICATION_CONFIRMATION
            ? {
                submissionConfirmed: true,
                submissionConfirmedAt:
                  matchedApp.submissionConfirmedAt ?? new Date(),
              }
            : {}),
        },
      });

      await tx.applicationLog.create({
        data: {
          userId: params.userId,
          applicationId: matchedApp.id,
          category: "RESPONSE",
          title: `Email detected (${classification.category.replace(/_/g, " ")}) — ${matchedCompany}`,
          description: `Matched "${params.subject}" (${Math.round(confidence * 100)}% confidence) and updated status to ${nextStatus}.`,
          status:
            nextStatus === ApplicationStatus.INTERVIEW ||
            nextStatus === ApplicationStatus.SELECTED
              ? "ATTENTION"
              : "COMPLETED",
        },
      });

      await tx.notification.create({
        data: {
          userId: params.userId,
          title: `${matchedCompany}: ${classification.employerResponseSummary}`,
          description: `Status automatically updated to ${nextStatus} from "${params.subject}".`,
          href: "/emails",
        },
      });

      statusUpdated = true;
    }

    if (classification.category === EmailCategory.INTERVIEW_INVITATION) {
      const details = extractInterviewDetails({
        subject: params.subject,
        body: params.bodyPreview,
        sender: params.sender,
      });
      await tx.interview.create({
        data: {
          userId: params.userId,
          applicationId: matchedApp?.id ?? null,
          companyName: matchedCompany ?? "Employer",
          jobTitle: matchedTitle ?? params.subject.slice(0, 120),
          interviewDate: details.interviewDate,
          interviewTime: details.interviewTime,
          timezone: details.timezone,
          interviewType: details.interviewType,
          meetingLink: details.meetingLink,
          recruiterName: details.recruiterName,
          recruiterEmail: details.recruiterEmail,
          sourceEmailId: email.id,
        },
      });
    }

    return { email, duplicate: false, statusUpdated };
  });

  return result;
}

export async function syncGmailMessages(
  userId: string,
  maxResults = 50,
  folder: SyncMailboxFolder = "ALL_MAIL"
): Promise<{
  syncedCount: number;
  skippedDuplicates: number;
  autoUpdatedApplications: number;
  folder: SyncMailboxFolder;
}> {
  const connection = await prisma.gmailConnection.findUnique({
    where: { userId },
  });
  if (!connection) {
    throw new AppError(
      "Gmail is not connected. Connect your Gmail account first.",
      400,
      "GMAIL_NOT_CONNECTED"
    );
  }

  let syncedCount = 0;
  let skippedDuplicates = 0;
  let autoUpdatedApplications = 0;

  if (connection.authMethod === "APP_PASSWORD") {
    if (!connection.gmailAddress) {
      throw new AppError(
        "Gmail address is missing on the saved App Password connection. Please reconnect.",
        400,
        "GMAIL_NOT_CONNECTED"
      );
    }

    const appPassword = decryptSecret(connection.encryptedAccessToken);
    const existingRows = await prisma.emailMessage.findMany({
      where: { userId, externalMessageId: { not: null } },
      select: { externalMessageId: true },
    });
    const existingMessageIds = new Set(
      existingRows
        .map((r) => r.externalMessageId)
        .filter((id): id is string => Boolean(id))
    );

    const fetched = await getAppPasswordTransport().fetchRecentInboxMessages({
      gmailAddress: connection.gmailAddress,
      appPassword,
      maxResults,
      folder,
      existingMessageIds,
    });

    const selfEmail = connection.gmailAddress.toLowerCase();

    for (const item of fetched) {
      if (item.sender.toLowerCase().includes(selfEmail)) {
        const existingSelf = await prisma.emailMessage.findFirst({
          where: { userId, externalMessageId: item.externalMessageId },
          select: { id: true },
        });
        if (existingSelf) {
          skippedDuplicates += 1;
          continue;
        }
        await prisma.emailMessage.create({
          data: {
            userId,
            externalMessageId: item.externalMessageId,
            threadId: item.threadId,
            sender: item.sender,
            recipient: item.recipient,
            subject: item.subject,
            bodyPreview: item.bodyPreview.slice(0, 4000),
            direction: EmailDirection.OUTBOUND,
            category: EmailCategory.OTHER,
            isRead: true,
            receivedAt: item.receivedAt,
          },
        });
        syncedCount += 1;
        continue;
      }

      const stored = await processAndStoreInboundEmail({
        userId,
        externalMessageId: item.externalMessageId,
        threadId: item.threadId,
        sender: item.sender,
        recipient: item.recipient,
        subject: item.subject,
        bodyPreview: item.bodyPreview,
        receivedAt: item.receivedAt,
      });

      if (stored.duplicate) {
        skippedDuplicates += 1;
      } else {
        syncedCount += 1;
        if (stored.statusUpdated) autoUpdatedApplications += 1;
      }
    }

    await prisma.gmailConnection.update({
      where: { userId },
      data: { lastSyncedAt: new Date() },
    });

    return { syncedCount, skippedDuplicates, autoUpdatedApplications, folder };
  }

  const { accessToken, gmailAddress } = await getValidGmailAccessToken(userId);

  const listParams = new URLSearchParams({
    maxResults: String(Math.min(maxResults, 100)),
  });
  if (folder === "INBOX") {
    listParams.set("labelIds", "INBOX");
  }
  const listRes = await fetch(
    `${env.GMAIL_API_BASE}/users/me/messages?${listParams.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!listRes.ok) {
    throw new AppError(
      `Failed to read Gmail messages (HTTP ${listRes.status})`,
      502,
      "GMAIL_READ_FAILED"
    );
  }

  const listJson = (await listRes.json()) as {
    messages?: { id: string; threadId?: string }[];
  };

  for (const ref of listJson.messages ?? []) {
    const msgRes = await fetch(
      `${env.GMAIL_API_BASE}/users/me/messages/${encodeURIComponent(ref.id)}?format=full`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!msgRes.ok) continue;

    const msg = (await msgRes.json()) as GmailMessagePayload;
    const headers = msg.payload?.headers ?? [];
    const getHeader = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;

    const sender = getHeader("From") ?? "unknown@employer.com";
    const recipient = getHeader("To") ?? gmailAddress ?? "me";
    const subject = getHeader("Subject") ?? "(No Subject)";
    const bodyPreview = extractBodyText(msg);
    const receivedAt = msg.internalDate
      ? new Date(Number(msg.internalDate))
      : new Date();

    const stored = await processAndStoreInboundEmail({
      userId,
      externalMessageId: msg.id,
      threadId: msg.threadId,
      sender,
      recipient,
      subject,
      bodyPreview,
      receivedAt,
    });

    if (stored.duplicate) {
      skippedDuplicates += 1;
    } else {
      syncedCount += 1;
      if (stored.statusUpdated) autoUpdatedApplications += 1;
    }
  }

  await prisma.gmailConnection.update({
    where: { userId },
    data: { lastSyncedAt: new Date() },
  });

  return { syncedCount, skippedDuplicates, autoUpdatedApplications, folder };
}

export async function sendApprovedEmailReply(params: {
  userId: string;
  emailId: string;
  approved: boolean;
  replyText?: string;
}) {
  if (!params.approved) {
    throw new BadRequestError(
      "Explicit user approval (approved: true) is required before sending an email reply."
    );
  }

  const email = await prisma.emailMessage.findFirst({
    where: { id: params.emailId, userId: params.userId },
  });
  if (!email) {
    throw new NotFoundError("Email message not found");
  }

  const bodyText = (params.replyText ?? email.suggestedReply ?? "").trim();
  if (!bodyText) {
    throw new BadRequestError("Reply content cannot be empty");
  }

  const connection = await prisma.gmailConnection.findUnique({
    where: { userId: params.userId },
  });
  if (!connection) {
    throw new AppError(
      "Gmail is not connected. Connect your Gmail account first.",
      400,
      "GMAIL_NOT_CONNECTED"
    );
  }

  const replySubject = email.subject.toLowerCase().startsWith("re:")
    ? email.subject
    : `Re: ${email.subject}`;

  let gmailAddress = connection.gmailAddress;

  if (connection.authMethod === "APP_PASSWORD") {
    if (!connection.gmailAddress) {
      throw new AppError(
        "Gmail address is missing on the saved App Password connection.",
        400,
        "GMAIL_NOT_CONNECTED"
      );
    }
    const appPassword = decryptSecret(connection.encryptedAccessToken);
    await getAppPasswordTransport().sendReply({
      gmailAddress: connection.gmailAddress,
      appPassword,
      to: email.sender,
      subject: replySubject,
      text: bodyText,
      inReplyTo: email.externalMessageId ?? email.threadId ?? undefined,
    });
  } else {
    const oauthToken = await getValidGmailAccessToken(params.userId);
    gmailAddress = oauthToken.gmailAddress;

    const rawMime = [
      `To: ${email.sender}`,
      `Subject: ${replySubject}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      ``,
      bodyText,
    ].join("\r\n");

    const encodedRaw = Buffer.from(rawMime, "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const sendRes = await fetch(`${env.GMAIL_API_BASE}/users/me/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${oauthToken.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        raw: encodedRaw,
        ...(email.threadId ? { threadId: email.threadId } : {}),
      }),
    });

    if (!sendRes.ok) {
      throw new AppError(
        `Gmail API failed to send approved reply (HTTP ${sendRes.status})`,
        502,
        "GMAIL_SEND_FAILED"
      );
    }
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.emailMessage.update({
      where: { id: email.id },
      data: {
        suggestedReply: bodyText,
        replyApproved: true,
        replySent: true,
        replySentAt: now,
        isRead: true,
      },
      include: {
        application: {
          include: { job: { include: { company: true } } },
        },
      },
    });

    await tx.emailMessage.create({
      data: {
        userId: params.userId,
        applicationId: email.applicationId,
        threadId: email.threadId,
        sender: gmailAddress ?? email.recipient,
        recipient: email.sender,
        subject: replySubject,
        bodyPreview: bodyText,
        direction: EmailDirection.OUTBOUND,
        category: email.category,
        isRead: true,
        receivedAt: now,
      },
    });

    await tx.applicationLog.create({
      data: {
        userId: params.userId,
        applicationId: email.applicationId,
        category: "RESPONSE",
        title: `Approved reply sent to ${email.sender}`,
        description: `Sent user-approved reply for "${replySubject}".`,
        status: "COMPLETED",
      },
    });

    return updated;
  });
}

export async function getEmailDashboardStats(
  userId: string
): Promise<EmailDashboardStats> {
  const [inbound, pendingAppsCount] = await Promise.all([
    prisma.emailMessage.findMany({
      where: { userId, direction: EmailDirection.INBOUND },
      select: { category: true, isRead: true },
    }),
    prisma.application.count({
      where: {
        userId,
        status: { in: ["APPLIED", "UNDER_REVIEW"] },
      },
    }),
  ]);

  let interviewInvitations = 0;
  let rejections = 0;
  let applicationConfirmations = 0;
  let assessments = 0;
  let offerLetters = 0;
  let unreadCount = 0;

  for (const item of inbound) {
    if (!item.isRead) unreadCount += 1;
    if (item.category === EmailCategory.INTERVIEW_INVITATION) {
      interviewInvitations += 1;
    } else if (item.category === EmailCategory.REJECTION) {
      rejections += 1;
    } else if (item.category === EmailCategory.APPLICATION_CONFIRMATION) {
      applicationConfirmations += 1;
    } else if (item.category === EmailCategory.ASSESSMENT) {
      assessments += 1;
    } else if (item.category === EmailCategory.OFFER_LETTER) {
      offerLetters += 1;
    }
  }

  return {
    totalResponses: inbound.length,
    interviewInvitations,
    rejections,
    applicationConfirmations,
    assessments,
    offerLetters,
    pendingResponses: pendingAppsCount,
    unreadCount,
  };
}

function buildMimeWithAttachment(params: {
  to: string;
  subject: string;
  bodyText: string;
  attachment?: EmailAttachmentPayload;
}): string {
  if (!params.attachment) {
    return [
      `To: ${params.to}`,
      `Subject: ${params.subject}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      ``,
      params.bodyText,
    ].join("\r\n");
  }

  const boundary = `jobpilot_${Date.now().toString(16)}`;
  const safeName = params.attachment.filename.replace(/["\r\n]/g, "_");
  const contentType =
    params.attachment.contentType ?? "application/octet-stream";
  const base64File =
    params.attachment.content
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") ?? "";

  return [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    ``,
    params.bodyText,
    ``,
    `--${boundary}`,
    `Content-Type: ${contentType}; name="${safeName}"`,
    `Content-Disposition: attachment; filename="${safeName}"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    base64File,
    `--${boundary}--`,
  ].join("\r\n");
}

export async function sendAuthorizedRecruiterEmail(params: {
  userId: string;
  applicationId?: string;
  to: string;
  subject: string;
  bodyText: string;
  attachment?: EmailAttachmentPayload;
}): Promise<{
  senderAddress: string;
  externalMessageId?: string;
  threadId?: string;
}> {
  const recipient = params.to.trim().toLowerCase();

  // Prevent duplicate recruiter outreach emails
  const existingOutbound = await prisma.emailMessage.findFirst({
    where: {
      userId: params.userId,
      direction: EmailDirection.OUTBOUND,
      recipient: { equals: recipient, mode: "insensitive" },
      ...(params.applicationId
        ? { applicationId: params.applicationId }
        : { subject: params.subject }),
    },
    select: { id: true },
  });
  if (existingOutbound) {
    throw new AppError(
      `Duplicate recruiter email prevented for ${recipient}.`,
      409,
      "DUPLICATE_RECRUITER_EMAIL"
    );
  }

  const connection = await prisma.gmailConnection.findUnique({
    where: { userId: params.userId },
  });
  if (!connection) {
    throw new AppError(
      "Gmail is not connected. Connect Gmail via OAuth 2.0 or App Password to send recruiter emails.",
      400,
      "GMAIL_NOT_CONNECTED"
    );
  }

  let senderAddress = connection.gmailAddress ?? "me";
  let externalMessageId: string | undefined;
  let threadId: string | undefined;

  if (connection.authMethod === "APP_PASSWORD") {
    if (!connection.gmailAddress) {
      throw new AppError(
        "Gmail address missing on App Password connection.",
        400,
        "GMAIL_NOT_CONNECTED"
      );
    }
    const appPassword = decryptSecret(connection.encryptedAccessToken);
    const result = await getAppPasswordTransport().sendReply({
      gmailAddress: connection.gmailAddress,
      appPassword,
      to: recipient,
      subject: params.subject,
      text: params.bodyText,
      attachments: params.attachment ? [params.attachment] : undefined,
    });
    senderAddress = connection.gmailAddress;
    externalMessageId = result.messageId;
  } else {
    const oauthToken = await getValidGmailAccessToken(params.userId);
    senderAddress = oauthToken.gmailAddress ?? senderAddress;

    const rawMime = buildMimeWithAttachment({
      to: recipient,
      subject: params.subject,
      bodyText: params.bodyText,
      attachment: params.attachment,
    });

    const encodedRaw = Buffer.from(rawMime, "utf8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const sendRes = await fetch(`${env.GMAIL_API_BASE}/users/me/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${oauthToken.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw: encodedRaw }),
    });

    if (!sendRes.ok) {
      throw new AppError(
        `Gmail API failed to send recruiter email (HTTP ${sendRes.status})`,
        502,
        "GMAIL_SEND_FAILED"
      );
    }

    const sendJson = (await sendRes.json().catch(() => ({}))) as {
      id?: string;
      threadId?: string;
    };
    externalMessageId = sendJson.id;
    threadId = sendJson.threadId;
  }

  await prisma.emailMessage.create({
    data: {
      userId: params.userId,
      applicationId: params.applicationId,
      externalMessageId,
      threadId,
      sender: senderAddress,
      recipient,
      subject: params.subject,
      bodyPreview: params.bodyText.slice(0, 4000),
      direction: EmailDirection.OUTBOUND,
      category: EmailCategory.OTHER,
      replyApproved: true,
      replySent: true,
      replySentAt: new Date(),
      isRead: true,
      receivedAt: new Date(),
    },
  });

  return { senderAddress, externalMessageId, threadId };
}
