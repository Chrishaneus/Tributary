import type { IncomingMessage } from "#lib/server/messages/types.ts";
import { TELEGRAM_TEXT_LIMIT } from "#lib/common/constants";
import { botCall } from "#lib/server/nodes/messaging/telegram-bot.ts";
import { networkPolicy } from "#lib/server/security";

/** A longer result is cut: a chat is no place for it, and Telegram limits how fast a bot may write. */
const MAX_PARTS = 5;
const SEND_LIMIT_MS = 30_000;

/** A text in pieces a message can hold, split at line ends where that leaves no short pieces. */
export function inMessages(text: string): string[] {
  const parts: string[] = [];
  let rest = text.trim();

  while (rest.length > TELEGRAM_TEXT_LIMIT && parts.length < MAX_PARTS - 1) {
    const lineEnd = rest.lastIndexOf("\n", TELEGRAM_TEXT_LIMIT);
    let end = lineEnd > TELEGRAM_TEXT_LIMIT / 2 ? lineEnd : TELEGRAM_TEXT_LIMIT;
    // Not between the two halves of an emoji.
    if (/[\uD800-\uDBFF]/.test(rest[end - 1])) {
      end--;
    }

    parts.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }

  if (rest.length > TELEGRAM_TEXT_LIMIT) {
    rest = `${rest.slice(0, TELEGRAM_TEXT_LIMIT - 2).trimEnd()} …`;
  }

  return rest ? [...parts, rest] : parts;
}

/** Answers a message in its chat, with several messages when the text is long. */
export async function replyTo(
  message: IncomingMessage,
  text: string,
  token: string,
): Promise<void> {
  for (const part of inMessages(text)) {
    await botCall({
      token,
      method: "sendMessage",
      params: {
        chat_id: Number(message.chat),
        text: part,
        reply_parameters: { message_id: Number(message.id), allow_sending_without_reply: true },
      },
      policy: networkPolicy(),
      signal: AbortSignal.timeout(SEND_LIMIT_MS),
      what: "Replying",
    });
  }
}
