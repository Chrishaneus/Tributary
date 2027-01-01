import { readText } from "#lib/server/http-reply.ts";
import { uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment, ChatService } from "#lib/server/nodes/types.ts";
import { guardedFetch, type NetworkPolicy, requireSecret } from "#lib/server/security";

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
  file,
  webhookSecret,
  signal,
  policy,
}: {
  service: ChatService;
  text: string;
  /** A file to post with the text; only Discord's webhooks take one. */
  file?: Attachment;
  webhookSecret: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<void> {
  const info = SERVICES[service];
  if (!text.trim() && !file) {
    throw new Error("The message is empty.");
  }

  if (info.maxLength && text.length > info.maxLength) {
    throw new Error(`${info.name} messages can be at most ${info.maxLength} characters; this one has ${text.length}.`);
  }

  const url = requireSecret(webhookSecret, "webhook URL");
  if (!/^https:\/\//i.test(url)) {
    throw new Error(`SECRET_${webhookSecret} must be an https:// webhook URL.`);
  }

  const payload = JSON.stringify(info.payload(text));
  const response = await guardedFetch(
    url,
    {
      method: "POST",
      headers: file ? {} : { "Content-Type": "application/json" },
      body: file ? uploadForm({ payload_json: payload }, "files[0]", file) : payload,
      signal,
    },
    policy,
  );
  if (!response.ok) {
    const reply = (await readText(response)).slice(0, 200);
    let hint = "";
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      hint = " Check that the webhook URL is still active.";
    } else if (response.status === 413) {
      hint = " The file is too large for this server.";
    }

    throw new Error(`${info.name} answered ${response.status}.${hint} ${reply}`.trim());
  }
}
