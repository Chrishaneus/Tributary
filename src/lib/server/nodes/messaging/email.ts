import type { EmailRequest } from "#lib/server/nodes/messaging/types.ts";
import { htmlToText } from "#lib/server/nodes/web/html-text.ts";
import {
  assertAllowed,
  BlockedUrlError,
  GuardedSocket,
  type NetworkPolicy,
  requireSecret,
} from "#lib/server/security";
import nodemailer from "nodemailer";

const MAX_RECIPIENTS = 20;
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/** Splits and checks a comma- or semicolon-separated recipient list. */
export function parseRecipients(to: string): string[] {
  const list = to
    .split(/[,;\n]/)
    .map((address) => address.trim())
    .filter(Boolean);
  if (list.length === 0) {
    throw new Error("Enter at least one recipient.");
  }

  if (list.length > MAX_RECIPIENTS) {
    throw new Error(`Send to at most ${MAX_RECIPIENTS} recipients at a time.`);
  }

  const bad = list.find((address) => !EMAIL.test(address));
  if (bad) {
    throw new Error(`"${bad}" isn't an email address.`);
  }

  return list;
}

/**
 * Sends an email over SMTP. The SMTP URL (with its password) comes from a secret and never shows in errors;
 * the mail server must be allowed by the network rules.
 */
export async function sendEmail(
  request: EmailRequest,
  signal: AbortSignal,
  policy: NetworkPolicy,
): Promise<{
  to: string[];
  messageId: string;
}> {
  const to = parseRecipients(request.to);
  if (!request.subject.trim()) {
    throw new Error("Enter a subject.");
  }

  const smtpUrl = requireSecret(request.smtpSecret, "SMTP URL");
  let server: URL;
  try {
    server = new URL(smtpUrl);
  } catch {
    throw new Error(
      `SECRET_${request.smtpSecret} must be an SMTP URL, such as smtps://user:password@smtp.example.com:465.`,
    );
  }

  if (server.protocol !== "smtp:" && server.protocol !== "smtps:") {
    throw new Error(`SECRET_${request.smtpSecret} must start with smtp:// or smtps://.`);
  }

  // The same rules as HTTP nodes decide which mail servers may be reached. The socket below checks the address it
  // connects to; this check is for a URL with a proxy (?proxy=…), which connects without that socket.
  await assertAllowed(new URL(`https://${server.hostname}`), policy);

  const from = request.from.trim() || decodeURIComponent(server.username);
  if (!EMAIL.test(from)) {
    throw new Error("Enter the sender address (From); the SMTP login isn't an email address.");
  }

  const transport = nodemailer.createTransport({
    url: smtpUrl,
    socket: new GuardedSocket(policy),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

  const stop = () => transport.close();

  signal.addEventListener("abort", stop, { once: true });

  try {
    const info = await transport.sendMail({
      from,
      to,
      subject: request.subject.trim(),
      ...(request.html ? { html: request.body, text: htmlToText(request.body) } : { text: request.body }),
      ...(request.file
        ? {
            attachments: [{ filename: request.file.name, contentType: request.file.type, content: request.file.bytes }],
          }
        : {}),
    });
    return { to, messageId: info.messageId };
  } catch (error) {
    if (signal.aborted) {
      throw new Error("Run cancelled.", { cause: error });
    }

    if (error instanceof BlockedUrlError) {
      throw error;
    }

    // nodemailer's messages name the server and the SMTP reply, never the password.
    throw new Error(`The email wasn't sent: ${(error as Error).message}`, { cause: error });
  } finally {
    signal.removeEventListener("abort", stop);
    transport.close();
  }
}
