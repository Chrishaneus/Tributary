// Telegram, through a bot: its token (from @BotFather) is a secret. Checked against the Bot API
// documentation (Bot API 10.5) in December 2026.
import { readReply } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { guardedFetch } from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";
import { TELEGRAM_CHAT, TELEGRAM_TEXT_LIMIT } from "#lib/common/constants/messaging.ts";
import type { TelegramConfig } from "#lib/common/types.ts";

interface BotReply {
  ok: boolean;
  result?: unknown;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
    migrate_to_chat_id?: number;
  };
}

/** Calls a Bot API method. Errors say what to fix; the engine hides the token if Telegram quotes it. */
async function botCall({
  token,
  method,
  params,
  policy,
  signal,
  what,
}: {
  token: string;
  method: string;
  params: Record<string, unknown>;
  policy: NetworkPolicy;
  signal: AbortSignal;
  what: string;
}): Promise<unknown> {
  const response = await guardedFetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
      signal,
    },
    policy,
  );

  const { text, data } = await readReply<BotReply>(response);
  if (data.ok) {
    return data.result;
  }

  const code = data.error_code ?? response.status;
  const description = data.description ?? (text.slice(0, 200) || "no reason given");
  let hint = "";
  if (code === 401 || code === 404) {
    hint = " Check the bot token: it's the one @BotFather gave you.";
  } else if (/chat not found/i.test(description)) {
    hint =
      " Check the chat id. A person must have started a chat with the bot, and the bot must be a member of a group or an admin of a channel.";
  } else if (/blocked by the user|bot was kicked|not a member/i.test(description)) {
    hint = " The bot can't write there any more.";
  } else if (code === 429 && data.parameters?.retry_after) {
    hint = ` Telegram asks to wait ${data.parameters.retry_after} seconds.`;
  } else if (data.parameters?.migrate_to_chat_id) {
    hint = ` The group became a supergroup; its new id is ${data.parameters.migrate_to_chat_id}.`;
  } else if (/can't parse entities/i.test(description)) {
    hint = " The formatting is broken: check the marks, or send it as plain text.";
  }

  throw new Error(`${what} failed (${code}): ${description}.${hint}`.replace(/\.\./g, "."));
}

const chatName = (chat: Record<string, unknown> | undefined) =>
  chat
    ? String(
        chat.title ??
          (chat.username ? `@${chat.username}` : [chat.first_name, chat.last_name].filter(Boolean).join(" ")),
      )
    : undefined;

/** Sends a message as the bot, or reads the messages it has received lately. */
export async function runTelegram({
  config,
  filled,
  signal,
  policy,
}: {
  config: TelegramConfig;
  filled: {
    chatId: string;
    text: string;
    replyTo: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const token = requireSecret(config.tokenSecret, "bot token");
  if (config.action === "updates") {
    // Without an offset nothing is marked as read, so running this again shows the same messages.
    const updates = (await botCall({
      token,
      method: "getUpdates",
      params: { limit: config.limit, allowed_updates: ["message", "channel_post"] },
      policy,
      signal,
      what: "Reading messages",
    })) as Record<string, unknown>[];

    const messages = updates
      .map((update) => (update.message ?? update.channel_post) as Record<string, unknown> | undefined)
      .filter((message): message is Record<string, unknown> => Boolean(message))
      .map((message) => {
        const chat = message.chat as Record<string, unknown>;
        const from = message.from as Record<string, unknown> | undefined;

        return {
          chatId: chat.id,
          chat: chatName(chat),
          chatType: chat.type,
          from: from ? chatName(from) : undefined,
          messageId: message.message_id,
          text: message.text ?? message.caption ?? "",
          date: new Date(Number(message.date) * 1000).toISOString(),
        };
      });

    return { text: JSON.stringify(messages, null, 2), meta: { messages: messages.length } };
  }

  const chatId = filled.chatId.trim();
  if (!TELEGRAM_CHAT.test(chatId)) {
    throw new Error("Give the chat as its id (a number, such as -1001234567890) or a public channel's @name.");
  }

  const text = filled.text.trim();
  if (!text) {
    throw new Error("The message is empty.");
  }

  if (config.parseMode === "none" && [...text].length > TELEGRAM_TEXT_LIMIT) {
    throw new Error(
      `Telegram messages can be at most ${TELEGRAM_TEXT_LIMIT} characters; this one has ${[...text].length}.`,
    );
  }

  const replyTo = filled.replyTo.trim();
  if (replyTo && !/^\d+$/.test(replyTo)) {
    throw new Error("The message to reply to must be its id, a number.");
  }

  const sent = (await botCall({
    token,
    method: "sendMessage",
    params: {
      chat_id: /^-?\d+$/.test(chatId) ? Number(chatId) : chatId,
      text,
      ...(config.parseMode !== "none" ? { parse_mode: config.parseMode } : {}),
      ...(config.silent ? { disable_notification: true } : {}),
      // If that message is gone, send anyway rather than fail.
      ...(replyTo ? { reply_parameters: { message_id: Number(replyTo), allow_sending_without_reply: true } } : {}),
    },
    policy,
    signal,
    what: "Sending the message",
  })) as Record<string, unknown>;

  const chat = sent.chat as Record<string, unknown>;

  return {
    text: JSON.stringify(
      {
        messageId: sent.message_id,
        chatId: chat.id,
        chat: chatName(chat),
      },
      null,
      2,
    ),
    meta: { chat: chatName(chat), messageId: sent.message_id },
  };
}
