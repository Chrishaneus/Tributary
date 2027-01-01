import type { IncomingMessage } from "#lib/server/messages/types.ts";
import { TELEGRAM_TEXT_LIMIT } from "#lib/common/constants";
import { inMessages } from "#lib/server/messages/message-parts.ts";
import { botCall } from "#lib/server/nodes/messaging/telegram-bot.ts";
import { networkPolicy } from "#lib/server/security";

const SEND_LIMIT_MS = 30_000;

/** Answers a message in its chat, with several messages when the text is long. */
export async function replyTo(
  message: IncomingMessage,
  text: string,
  token: string,
): Promise<void> {
  for (const part of inMessages(text, TELEGRAM_TEXT_LIMIT)) {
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
