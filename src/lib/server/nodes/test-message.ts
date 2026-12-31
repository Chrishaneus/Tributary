// "Send a test message" from a messaging node's menu: sends a fixed message with the node's settings, so
// they can be checked without running the workflow. It really sends, so the editor asks first. The
// message text is fixed (the node's own text may use placeholders only a run can fill in).
import type { ChatWebhookConfig, EmailConfig } from "#lib/common/types.ts";
import { postChatMessage } from "#lib/server/nodes/chat-webhook.ts";
import type { ChatService } from "#lib/server/nodes/types.ts";
import { sendEmail } from "#lib/server/nodes/email.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";

export const TEST_MESSAGE_KINDS = ["slack", "discord", "teams", "email"] as const;
export type TestMessageKind = (typeof TEST_MESSAGE_KINDS)[number];

export const TEST_TEXT = "Test message from Tributary. If you can read this, the node's settings work.";
const TEST_SUBJECT = "Test message from Tributary";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (
  config: Record<string, unknown>,
  key: string,
) => (typeof config[key] === "string" ? (config[key] as string) : "");

/** Sends the test message. Returns what was done, for the editor to show. */
export async function sendTestMessage({
  kind,
  config,
  signal,
  policy,
}: {
  kind: TestMessageKind;
  config: unknown;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<string> {
  if (!isObject(config)) {
    throw new Error("Send the node's settings.");
  }

  if (kind === "email") {
    const emailConfig: EmailConfig = {
      to: text(config, "to"),
      subject: TEST_SUBJECT,
      body: TEST_TEXT,
      html: false,
      from: text(config, "from"),
      smtpSecret: text(config, "smtpSecret"),
    };
    if (!emailConfig.smtpSecret.trim()) {
      throw new Error("Enter the secret that holds the SMTP URL first.");
    }

    if (emailConfig.to.includes("{{") || emailConfig.from.includes("{{")) {
      throw new Error(
        "The recipients or the sender use placeholders, which only a run fills in. Test with fixed addresses.",
      );
    }

    const sent = await sendEmail(emailConfig, signal, policy);

    return `Sent a test email to ${sent.to.join(", ")}.`;
  }

  const chatConfig: ChatWebhookConfig = { text: TEST_TEXT, webhookSecret: text(config, "webhookSecret") };
  if (!chatConfig.webhookSecret.trim()) {
    throw new Error("Enter the secret that holds the webhook URL first.");
  }

  await postChatMessage({
    service: kind as ChatService,
    text: chatConfig.text,
    webhookSecret: chatConfig.webhookSecret,
    signal,
    policy,
  });
  const names: Record<ChatService, string> = { slack: "Slack", discord: "Discord", teams: "Teams" };

  return `Sent a test message to ${names[kind as ChatService]}.`;
}
