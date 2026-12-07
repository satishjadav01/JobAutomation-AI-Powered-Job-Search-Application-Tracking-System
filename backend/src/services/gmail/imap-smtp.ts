import dns from "node:dns";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { AppError, BadRequestError } from "../../lib/errors";

// Force IPv4 resolution first so cloud containers (Render/Docker) do not hang on unreachable IPv6 routes to Gmail
dns.setDefaultResultOrder("ipv4first");

export type SyncMailboxFolder = "ALL_MAIL" | "INBOX";

export interface FetchedImapEmail {
  externalMessageId: string;
  threadId?: string;
  sender: string;
  recipient: string;
  subject: string;
  bodyPreview: string;
  receivedAt: Date;
}

export interface EmailAttachmentPayload {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface SendSmtpReplyParams {
  gmailAddress: string;
  appPassword: string;
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string;
  attachments?: EmailAttachmentPayload[];
}

export interface AppPasswordTransport {
  verifyCredentials(params: {
    gmailAddress: string;
    appPassword: string;
  }): Promise<void>;
  fetchRecentInboxMessages(params: {
    gmailAddress: string;
    appPassword: string;
    maxResults: number;
    folder?: SyncMailboxFolder;
    existingMessageIds?: Set<string>;
  }): Promise<FetchedImapEmail[]>;
  sendReply(params: SendSmtpReplyParams): Promise<{ messageId?: string }>;
}

export function normalizeAppPassword(raw: string): string {
  return raw.replace(/\s+/g, "").trim();
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapGmailAuthError(
  err: unknown,
  context: "verify" | "sync" | "send",
): AppError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes("invalid credentials") ||
    lower.includes("application-specific password") ||
    lower.includes("username and password not accepted") ||
    lower.includes("authentication failed") ||
    lower.includes("badcredentials") ||
    lower.includes("eauth")
  ) {
    return new AppError(
      "Gmail rejected your email or App Password. Ensure 2-Step Verification is enabled and use a 16-character Google App Password (not your regular Gmail password).",
      401,
      "GMAIL_APP_PASSWORD_INVALID",
    );
  }

  if (
    lower.includes("enotfound") ||
    lower.includes("etimedout") ||
    lower.includes("econnrefused") ||
    lower.includes("timeout") ||
    lower.includes("greeting never received")
  ) {
    return new AppError(
      "Connection to Gmail IMAP/SMTP timed out. Ensure your network or hosting provider allows outbound ports 993/465/587, or connect via Gmail OAuth 2.0 (HTTPS).",
      502,
      "GMAIL_NETWORK_ERROR",
    );
  }

  const prefix =
    context === "verify"
      ? "Failed to verify Gmail App Password"
      : context === "sync"
        ? "Failed to sync Gmail inbox via IMAP"
        : "Failed to send approved reply via Gmail SMTP";

  return new AppError(
    `${prefix}: ${rawMessage.slice(0, 200)}`,
    502,
    "GMAIL_IMAP_SMTP_ERROR",
  );
}

async function resolveIpv4Host(hostname: string): Promise<string> {
  try {
    const addresses = await dns.promises.resolve4(hostname);
    if (addresses.length > 0) return addresses[0];
  } catch {
    // Fallback to hostname if resolve4 fails
  }
  return hostname;
}

async function createSmtpTransporter(
  gmailAddress: string,
  appPassword: string,
  port: 465 | 587 = 465,
) {
  const hostIp = await resolveIpv4Host("smtp.gmail.com");
  return nodemailer.createTransport({
    host: hostIp,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    tls: { servername: "smtp.gmail.com" },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
    auth: {
      user: gmailAddress,
      pass: appPassword,
    },
  });
}

function isTimeoutOrNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("etimedout") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("ehostunreach") ||
    msg.includes("greeting never received")
  );
}

async function verifySmtpWithFallback(
  gmailAddress: string,
  appPassword: string,
): Promise<void> {
  const smtp465 = await createSmtpTransporter(gmailAddress, appPassword, 465);
  try {
    await smtp465.verify();
    return;
  } catch (err) {
    if (!isTimeoutOrNetworkError(err)) {
      throw err;
    }
  } finally {
    smtp465.close();
  }

  // Fallback to STARTTLS port 587 if port 465 is blocked/throttled
  const smtp587 = await createSmtpTransporter(gmailAddress, appPassword, 587);
  try {
    await smtp587.verify();
  } finally {
    smtp587.close();
  }
}

async function createImapClient(gmailAddress: string, appPassword: string) {
  const hostIp = await resolveIpv4Host("imap.gmail.com");
  return new ImapFlow({
    host: hostIp,
    port: 993,
    secure: true,
    servername: "imap.gmail.com",
    logger: false,
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 25_000,
    auth: {
      user: gmailAddress,
      pass: appPassword,
    },
  });
}

const defaultTransport: AppPasswordTransport = {
  async verifyCredentials({ gmailAddress, appPassword }) {
    const cleanPassword = normalizeAppPassword(appPassword);
    if (cleanPassword.length < 8) {
      throw new BadRequestError(
        "Enter a valid Google App Password (typically 16 characters).",
      );
    }

    const verifyImap = async () => {
      const imap = await createImapClient(gmailAddress, cleanPassword);
      try {
        await imap.connect();
        await imap.logout().catch(() => {});
      } catch (err) {
        await imap.close();
        throw err;
      }
    };

    try {
      await verifyImap();
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw mapGmailAuthError(err, "verify");
    }

    try {
      await verifySmtpWithFallback(gmailAddress, cleanPassword);
    } catch (err) {
      if (!isTimeoutOrNetworkError(err)) {
        if (err instanceof AppError) throw err;
        throw mapGmailAuthError(err, "verify");
      }

      // IMAP is sufficient for inbox syncing on hosted environments that block
      // outbound SMTP. Sending will retry ports 465 and 587 when needed.
      console.warn(
        "Gmail SMTP verification unavailable; IMAP connection verified:",
        mapGmailAuthError(err, "verify").message,
      );
    }
  },

  async fetchRecentInboxMessages({
    gmailAddress,
    appPassword,
    maxResults,
    folder = "ALL_MAIL",
    existingMessageIds,
  }) {
    const cleanPassword = normalizeAppPassword(appPassword);
    const imap = await createImapClient(gmailAddress, cleanPassword);

    try {
      await imap.connect();

      let targetMailbox = "INBOX";
      if (folder === "ALL_MAIL") {
        try {
          const mailboxes = await imap.list();
          const allMailBox = mailboxes.find(
            (m) =>
              m.specialUse === "\\All" ||
              m.path.toLowerCase() === "[gmail]/all mail" ||
              m.path.toLowerCase() === "[google mail]/all mail",
          );
          if (allMailBox) {
            targetMailbox = allMailBox.path;
          }
        } catch {
          targetMailbox = "INBOX";
        }
      }

      const lock = await imap.getMailboxLock(targetMailbox);

      try {
        const allUids = await imap.search({ all: true }, { uid: true });
        if (!allUids || allUids.length === 0) {
          return [];
        }

        const recentUids = allUids.slice(-maxResults).reverse();
        let uidsToFetch = recentUids;

        if (existingMessageIds && existingMessageIds.size > 0) {
          const uncachedUids: number[] = [];
          for await (const headerMsg of imap.fetch(
            recentUids,
            { uid: true, envelope: true },
            { uid: true },
          )) {
            const msgId = headerMsg.envelope?.messageId?.trim();
            if (!msgId || !existingMessageIds.has(msgId)) {
              uncachedUids.push(headerMsg.uid);
            }
          }
          uidsToFetch = uncachedUids;
        }

        if (uidsToFetch.length === 0) {
          return [];
        }

        const results: FetchedImapEmail[] = [];
        const batchSize = 25;

        for (let i = 0; i < uidsToFetch.length; i += batchSize) {
          const batch = uidsToFetch.slice(i, i + batchSize);
          for await (const msg of imap.fetch(
            batch,
            { uid: true, source: true, internalDate: true },
            { uid: true },
          )) {
            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source);

            const sender =
              parsed.from?.value?.[0]?.address ??
              parsed.from?.text ??
              "unknown@employer.com";

            const toField = parsed.to;
            let recipient = gmailAddress;
            if (toField && !Array.isArray(toField)) {
              recipient =
                toField.value?.[0]?.address ?? toField.text ?? gmailAddress;
            } else if (Array.isArray(toField) && toField[0]) {
              recipient =
                toField[0].value?.[0]?.address ??
                toField[0].text ??
                gmailAddress;
            }

            const rawText =
              parsed.text?.trim() ||
              (typeof parsed.html === "string"
                ? stripHtmlTags(parsed.html)
                : "");

            const referenceId = Array.isArray(parsed.references)
              ? parsed.references[0]
              : parsed.references;

            results.push({
              externalMessageId:
                parsed.messageId ?? `imap-${targetMailbox}-uid-${msg.uid}`,
              threadId:
                parsed.inReplyTo ??
                referenceId ??
                parsed.messageId ??
                undefined,
              sender,
              recipient,
              subject: parsed.subject?.trim() || "(No Subject)",
              bodyPreview: rawText.slice(0, 3500) || "(Empty message body)",
              receivedAt:
                parsed.date ??
                (msg.internalDate instanceof Date
                  ? msg.internalDate
                  : new Date()),
            });
          }
        }

        return results;
      } finally {
        lock.release();
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw mapGmailAuthError(err, "sync");
    } finally {
      await imap.logout().catch(() => {});
    }
  },

  async sendReply({
    gmailAddress,
    appPassword,
    to,
    subject,
    text,
    inReplyTo,
    attachments,
  }) {
    const cleanPassword = normalizeAppPassword(appPassword);
    const mailOptions = {
      from: gmailAddress,
      to,
      subject,
      text,
      ...(inReplyTo && inReplyTo.includes("@")
        ? { inReplyTo, references: inReplyTo }
        : {}),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    };

    const smtp465 = await createSmtpTransporter(gmailAddress, cleanPassword, 465);
    try {
      const info = await smtp465.sendMail(mailOptions);
      return { messageId: info.messageId };
    } catch (err) {
      if (!isTimeoutOrNetworkError(err)) {
        throw mapGmailAuthError(err, "send");
      }
    } finally {
      smtp465.close();
    }

    const smtp587 = await createSmtpTransporter(gmailAddress, cleanPassword, 587);
    try {
      const info = await smtp587.sendMail(mailOptions);
      return { messageId: info.messageId };
    } catch (err) {
      throw mapGmailAuthError(err, "send");
    } finally {
      smtp587.close();
    }
  },
};

let activeTransport: AppPasswordTransport = defaultTransport;

export function getAppPasswordTransport(): AppPasswordTransport {
  return activeTransport;
}

export function setAppPasswordTransportForTests(
  transport: AppPasswordTransport | null,
): void {
  activeTransport = transport ?? defaultTransport;
}
