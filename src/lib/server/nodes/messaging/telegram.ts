// Telegram, through a bot: its token (from @BotFather) is a secret.
import type { TextResult } from "#lib/server/engine/types.ts";
import { botCall, chatName } from "#lib/server/nodes/messaging/telegram-bot.ts";
import { type NetworkPolicy, requireSecret } from "#lib/server/security";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import {
  TELEGRAM_CAPTION_LIMIT,
  TELEGRAM_CHAT,
  TELEGRAM_TEXT_LIMIT,
} from "#lib/common/constants";
import type { TelegramConfig } from "#lib/common/types";

/** Larger pictures are sent as documents, which keep their quality too. */
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

/** The Bot API method for each type of file it shows or plays; it sends any other as a document. */
const METHODS: Record<
  string,
  {
    method: string;
    field: string;
  }
> = {
  "image/jpeg": { method: "sendPhoto", field: "photo" },
  "image/png": { method: "sendPhoto", field: "photo" },
  "image/webp": { method: "sendPhoto", field: "photo" },
  "image/gif": { method: "sendAnimation", field: "animation" },
  "video/mp4": { method: "sendVideo", field: "video" },
  "audio/mpeg": { method: "sendAudio", field: "audio" },
  "audio/mp4": { method: "sendAudio", field: "audio" },
  "audio/ogg": { method: "sendVoice", field: "voice" },
};

function uploadMethod(file: Attachment) {
  const method = METHODS[file.type];
  const isLargePhoto = method?.field === "photo" && file.bytes.byteLength > MAX_PHOTO_BYTES;

  return method && !isLargePhoto ? method : { method: "sendDocument", field: "document" };
}

/** The messages the bot has received lately. */
async function readMessages({
  token,
  limit,
  signal,
  policy,
}: {
  token: string;
  limit: number;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  // Without an offset nothing is marked as read, so running this again shows the same messages.
  const updates = (await botCall({
    token,
    method: "getUpdates",
    params: { limit, allowed_updates: ["message", "channel_post"] },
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

/** Sends a message as the bot, or reads the messages it has received lately. */
export async function runTelegram({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: TelegramConfig;
  filled: {
    chatId: string;
    text: string;
    replyTo: string;
  };
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const token = requireSecret(config.tokenSecret, "bot token");
  if (config.action === "updates") {
    return readMessages({
      token,
      limit: config.limit,
      signal,
      policy,
    });
  }

  const chatId = filled.chatId.trim();
  if (!TELEGRAM_CHAT.test(chatId)) {
    throw new Error("Give the chat as its id (a number, such as -1001234567890) or a public channel's @name.");
  }

  const text = filled.text.trim();
  if (!text && !file) {
    throw new Error("The message is empty.");
  }

  const limit = file ? TELEGRAM_CAPTION_LIMIT : TELEGRAM_TEXT_LIMIT;
  if (config.parseMode === "none" && [...text].length > limit) {
    throw new Error(
      `Telegram ${file ? "captions" : "messages"} can be at most ${limit} characters; this one has ${[...text].length}.`,
    );
  }

  const replyTo = filled.replyTo.trim();
  if (replyTo && !/^\d+$/.test(replyTo)) {
    throw new Error("The message to reply to must be its id, a number.");
  }

  const upload = file ? uploadMethod(file) : undefined;
  const sent = (await botCall({
    token,
    method: upload?.method ?? "sendMessage",
    file: upload && file ? { field: upload.field, attachment: file } : undefined,
    params: {
      chat_id: /^-?\d+$/.test(chatId) ? Number(chatId) : chatId,
      ...(file ? { caption: text || undefined } : { text }),
      ...(config.parseMode !== "none" ? { parse_mode: config.parseMode } : {}),
      ...(config.silent ? { disable_notification: true } : {}),
      // If that message is gone, send anyway rather than fail.
      ...(replyTo ? { reply_parameters: { message_id: Number(replyTo), allow_sending_without_reply: true } } : {}),
    },
    policy,
    signal,
    what: file ? "Sending the file" : "Sending the message",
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
    meta: { chat: chatName(chat), messageId: sent.message_id, ...attachmentMeta(file) },
  };
}
