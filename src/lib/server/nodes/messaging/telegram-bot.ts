// Calls to Telegram's Bot API, shared by the Telegram node and the message trigger. Checked against its
// documentation (Bot API 10.5) in December 2026.
import { readReply } from "#lib/server/http-reply.ts";
import { uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";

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

/** A refusal from the Bot API, saying what to fix. */
export class TelegramError extends Error {
  readonly code: number;
  /** How long Telegram asks to wait, when it gets too many requests. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    message: string,
    code: number,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The parameters as form fields: text as it is, the rest as JSON. */
const asFields = (params: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(params)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, typeof value === "string" ? value : JSON.stringify(value)]),
  );

/** Calls a Bot API method. Errors say what to fix; whoever shows them hides the token, should Telegram quote it. */
export async function botCall({
  token,
  method,
  params,
  file,
  policy,
  signal,
  what,
}: {
  token: string;
  method: string;
  params: Record<string, unknown>;
  /** A file to upload, and the parameter it is. */
  file?: {
    field: string;
    attachment: Attachment;
  };
  policy: NetworkPolicy;
  signal: AbortSignal;
  what: string;
}): Promise<unknown> {
  const response = await guardedFetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: file ? {} : { "content-type": "application/json" },
      body: file ? uploadForm(asFields(params), file.field, file.attachment) : JSON.stringify(params),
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

  throw new TelegramError(
    `${what} failed (${code}): ${description}.${hint}`.replace(/\.\./g, "."),
    code,
    data.parameters?.retry_after,
  );
}

/** A chat's title, or a person's @name or name. */
export const chatName = (chat: Record<string, unknown> | undefined) =>
  chat
    ? String(
        chat.title ??
          (chat.username ? `@${chat.username}` : [chat.first_name, chat.last_name].filter(Boolean).join(" ")),
      )
    : undefined;
