import nodemailer from "nodemailer";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import { assertAllowed, type NetworkPolicy } from "#lib/server/security/network-guard.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";

const MAX_RECIPIENTS = 20;
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export interface EmailRequest {
  to: string;
  subject: string;
  body: string;
  html: boolean;
  /** Sender address; empty uses the login name from the SMTP URL. */
  from: string;
  /** Secret holding the SMTP URL, such as smtps://user:password@smtp.example.com:465. */
  smtpSecret: string;
}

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

  // The same rules as HTTP nodes decide which mail servers may be reached.
  await assertAllowed(new URL(`https://${server.hostname}`), policy);

  const from = request.from.trim() || decodeURIComponent(server.username);
  if (!EMAIL.test(from)) {
    throw new Error("Enter the sender address (From); the SMTP login isn't an email address.");
  }

  const transport = nodemailer.createTransport({
    url: smtpUrl,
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
    });
    return { to, messageId: info.messageId };
  } catch (error) {
    if (signal.aborted) {
      throw new Error("Run cancelled.", { cause: error });
    }

    // nodemailer's messages name the server and the SMTP reply, never the password.
    throw new Error(`The email wasn't sent: ${(error as Error).message}`, { cause: error });
  } finally {
    signal.removeEventListener("abort", stop);
    transport.close();
  }
}
