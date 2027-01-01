// Telegram, through a bot: its token (from @BotFather) is a secret.
import type { TextResult } from "#lib/server/engine/types.ts";
import { botCall, chatName } from "#lib/server/nodes/messaging/telegram-bot.ts";
import { type NetworkPolicy, requireSecret } from "#lib/server/security";
import { TELEGRAM_CHAT, TELEGRAM_TEXT_LIMIT } from "#lib/common/constants";
import type { TelegramConfig } from "#lib/common/types";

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
