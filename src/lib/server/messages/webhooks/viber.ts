// Messages to a Viber bot, which Viber sends to the one address the bot's webhook is set to. Checked against
// Viber's REST bot API documentation in January 2027.
import type { WebhookService } from "#lib/server/messages/types.ts";
import { NODE_DEFAULTS, VIBER_SENDER_LIMIT, VIBER_TEXT_LIMIT } from "#lib/common/constants";
import { jsonFields, readReply } from "#lib/server/http-reply.ts";
import { webhookAddress } from "#lib/server/messages/webhook-address.ts";
import { runViber } from "#lib/server/nodes/messaging";
import { guardedFetch, networkPolicy, requireSecret } from "#lib/server/security";

const API = "https://chatapi.viber.com/pa";

/** The parts of a callback this reads. */
interface Callback {
  event?: string;
  /** In milliseconds since 1970. */
  timestamp?: number;
  message_token?: string;
  sender?: {
    id?: string;
    name?: string;
  };
  message?: { text?: string };
}

/** Viber's message ids are longer than JavaScript's numbers can hold, so they're read as text. */
const withTextIds = (body: string) => body.replace(/"message_token"\s*:\s*(\d+)/g, '"message_token":"$1"');

async function call({
  method,
  params,
  token,
  signal,
}: {
  method: string;
  params: Record<string, unknown>;
  token: string;
  signal: AbortSignal;
}): Promise<Record<string, unknown>> {
  const response = await guardedFetch(
    `${API}/${method}`,
    {
      method: "POST",
      headers: { "x-viber-auth-token": token, "content-type": "application/json" },
      body: JSON.stringify(params),
      signal,
    },
    networkPolicy(),
  );

  const { data, text } = await readReply(response);
  // Viber answers 200 even when it refuses; the status says what happened.
  if (!response.ok || data.status !== 0) {
    const reason = data.status_message ?? (text.slice(0, 200) || "no reason given");
    throw new Error(
      method === "set_webhook"
        ? `Viber couldn't send messages to ${String(params.url)}: ${String(reason)}. The address must be reachable from the internet, with a certificate that isn't self-signed.`
        : `Viber refused the bot's token (${String(data.status ?? response.status)}): ${String(reason)}.`,
    );
  }

  return data;
}

export const viberWebhook: WebhookService = {
  signatureHeader: "x-viber-content-signature",
  textLimit: VIBER_TEXT_LIMIT,
  signingKey: ({ tokenSecret }) => requireSecret(tokenSecret, "bot token"),

  read(body) {
    const { event, timestamp, message_token: id, sender, message } = jsonFields<Callback>(withTextIds(body));
    if (
      event !== "message" ||
      !id ||
      !sender?.id
    ) {
      return [];
    }

    const name = sender.name || sender.id;

    return [
      {
        message: { chat: sender.id, id, from: name, text: (message?.text ?? "").trim(), chatName: name },
        sentAt: timestamp ?? 0,
      },
    ];
  },

  /** Points the bot at this app, unless it is already. Viber calls the address before it accepts it. */
  async connect(
    trigger,
    signal,
  ) {
    const token = requireSecret(trigger.tokenSecret, "bot token");
    const url = webhookAddress("viber");
    if (!url.startsWith("https://")) {
      throw new Error(
        "Viber needs this app's public address: set WEBHOOK_ORIGIN in .env to one that starts with https://, and restart.",
      );
    }

    const bot = await call({
      method: "get_account_info",
      params: {},
      token,
      signal,
    });
    if (bot.webhook !== url) {
      // No event types: only messages and subscriptions, which can't be left out.
      await call({
        method: "set_webhook",
        params: { url, event_types: [], send_name: true },
        token,
        signal,
      });
    }

    return String(bot.name ?? "the bot");
  },

  send: ({
    trigger,
    chat,
    text,
    bot,
    signal,
  }) =>
    runViber({
      config: {
        ...NODE_DEFAULTS.viber.config,
        tokenSecret: trigger.tokenSecret,
        senderName: [...(bot ?? NODE_DEFAULTS.viber.config.senderName)].slice(0, VIBER_SENDER_LIMIT).join(""),
      },
      filled: { receivers: chat, text, fileUrl: "" },
      signal,
      policy: networkPolicy(),
    }),
};
