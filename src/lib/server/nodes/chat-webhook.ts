import { guardedFetch, type NetworkPolicy } from "#lib/server/security/network-guard.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";

/** Chat services that take messages through a webhook URL. */
export type ChatService = "slack" | "discord" | "teams";

interface ServiceInfo {
  name: string;
  /** The JSON body the service expects for a plain message. */
  payload: (text: string) => unknown;
  /** Longest message the service accepts, if it has a limit. */
  maxLength?: number;
}

const SERVICES: Record<ChatService, ServiceInfo> = {
  slack: { name: "Slack", payload: (text) => ({ text }) },
  // Discord rejects messages over 2000 characters, so they're refused here with a clearer reason.
  discord: { name: "Discord", payload: (content) => ({ content }), maxLength: 2000 },
  // Teams webhooks made with the Workflows app ("Post to a channel when a webhook request is received")
  // expect an Adaptive Card. Markdown in the text block is rendered.
  teams: {
    name: "Teams",
    payload: (text) => ({
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.4",
            body: [{ type: "TextBlock", text, wrap: true }],
          },
        },
      ],
    }),
  },
};

/**
 * Posts a message to a chat service's incoming webhook. The webhook URL is a secret, so it's read from
 * SECRET_<name> and never appears in errors, run logs or history.
 */
export async function postChatMessage({
  service,
  text,
  webhookSecret,
  signal,
  policy,
}: {
  service: ChatService;
  text: string;
  webhookSecret: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<void> {
  const info = SERVICES[service];
  if (!text.trim()) {
    throw new Error("The message is empty.");
  }

  if (info.maxLength && text.length > info.maxLength) {
    throw new Error(`${info.name} messages can be at most ${info.maxLength} characters; this one has ${text.length}.`);
  }

  const url = requireSecret(webhookSecret, "webhook URL");
  if (!/^https:\/\//i.test(url)) {
    throw new Error(`SECRET_${webhookSecret} must be an https:// webhook URL.`);
  }

  const response = await guardedFetch(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(info.payload(text)),
      signal,
    },
    policy,
  );
  if (!response.ok) {
    const reply = (await response.text()).slice(0, 200);
    const hint =
      response.status === 401 || response.status === 403 || response.status === 404
        ? " Check that the webhook URL is still active."
        : "";

    throw new Error(`${info.name} answered ${response.status}.${hint} ${reply}`.trim());
  }
}
