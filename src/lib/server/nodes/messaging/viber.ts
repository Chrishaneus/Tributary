// Viber, through a bot's REST API with its token kept as a secret. Checked against Viber's REST bot API
// documentation (7.3.0) in December 2026. Since February 2024, Viber only creates bots on commercial terms.
import type { ViberReply } from "#lib/server/nodes/messaging/types.ts";
import { readReply } from "#lib/server/http/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import {
  guardedFetch,
  type NetworkPolicy,
  requireSecret,
} from "#lib/server/security";
import { viberReceivers } from "#lib/common/messaging/recipients.ts";
import { attachmentMeta } from "#lib/server/nodes/files/attachment.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import {
  VIBER_BROADCAST_LIMIT,
  VIBER_CAPTION_LIMIT,
  VIBER_SENDER_LIMIT,
  VIBER_TEXT_LIMIT,
} from "#lib/common/constants";
import type { ViberConfig } from "#lib/common/types";

const API = "https://chatapi.viber.com/pa";

/** What some of Viber's status codes mean for the person. */
const HINTS: Record<number, string> = {
  2: "Check the bot's token.",
  5: "No Viber user has that id.",
  6: "That person isn't subscribed to the bot: they must message it first.",
  12: "Viber is limiting how fast the bot sends; try again shortly.",
  23: "The bot has used this month's free messages.",
  24: "The bot's account has no balance left.",
};

const reason = (
  status: number,
  message: string,
) => `${message} (status ${status}).${HINTS[status] ? ` ${HINTS[status]}` : ""}`;

const PICTURES = ["image/jpeg", "image/png", "image/gif"];
const MAX_VIDEO_BYTES = 26 * 1024 * 1024;

/** What to send: one message, or two when Viber can't show the text with the file. */
function viberMessages(
  text: string,
  url: string,
  file: Attachment | undefined,
): Record<string, unknown>[] {
  if (!file) {
    return [{ type: "text", text }];
  }

  const size = file.bytes.byteLength;
  if (PICTURES.includes(file.type)) {
    return [...text].length <= VIBER_CAPTION_LIMIT
      ? [{ type: "picture", text, media: url }]
      : [
          { type: "picture", text: "", media: url },
          { type: "text", text },
        ];
  }

  const message =
    file.type === "video/mp4" && size <= MAX_VIDEO_BYTES
      ? { type: "video", media: url, size }
      : { type: "file", media: url, size, file_name: file.name };

  return text ? [message, { type: "text", text }] : [message];
}

function checkLimits({
  receivers,
  text,
  sender,
  hasFile,
}: {
  receivers: string[];
  text: string;
  sender: string;
  hasFile: boolean;
}): void {
  if (!receivers.length) {
    throw new Error("Give at least one receiver id.");
  }

  if (receivers.length > VIBER_BROADCAST_LIMIT) {
    throw new Error(
      `Viber broadcasts reach at most ${VIBER_BROADCAST_LIMIT} people; this list has ${receivers.length}.`,
    );
  }

  if (!text && !hasFile) {
    throw new Error("The message is empty.");
  }

  if ([...text].length > VIBER_TEXT_LIMIT) {
    throw new Error(`Viber messages can be at most ${VIBER_TEXT_LIMIT} characters; this one has ${[...text].length}.`);
  }

  if (!sender || [...sender].length > VIBER_SENDER_LIMIT) {
    throw new Error(`Give the sender a name of 1 to ${VIBER_SENDER_LIMIT} characters.`);
  }
}

/** Sends one message, and throws with Viber's reason when it refuses. */
async function post({
  message,
  receivers,
  sender,
  token,
  signal,
  policy,
}: {
  message: Record<string, unknown>;
  receivers: string[];
  sender: string;
  token: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<Partial<ViberReply>> {
  const broadcast = receivers.length > 1;
  const response = await guardedFetch(
    `${API}/${broadcast ? "broadcast_message" : "send_message"}`,
    {
      method: "POST",
      headers: { "x-viber-auth-token": token, "content-type": "application/json" },
      body: JSON.stringify({
        ...(broadcast ? { broadcast_list: receivers } : { receiver: receivers[0] }),
        ...message,
        sender: { name: sender },
      }),
      signal,
    },
    policy,
  );

  const { text: raw, data } = await readReply<ViberReply>(response);
  if (data.status === undefined) {
    throw new Error(`Viber answered ${response.status}: ${raw.slice(0, 200)}`);
  }

  // Viber answers 200 even when it refuses; the status says what happened.
  if (!response.ok || data.status !== 0) {
    throw new Error(`Viber refused the message: ${reason(data.status, data.status_message ?? "no reason given")}`);
  }

  return data;
}

/** Sends a message to one subscriber, or broadcasts it to several (up to 300). */
export async function runViber({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: ViberConfig;
  filled: {
    receivers: string;
    text: string;
    /** The file's public address, or nothing. */
    fileUrl: string;
  };
  /** The file at that address. */
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const token = requireSecret(config.tokenSecret, "bot token");
  const receivers = viberReceivers(filled.receivers);
  const text = filled.text.trim();
  const sender = config.senderName.trim();

  checkLimits({
    receivers,
    text,
    sender,
    hasFile: Boolean(file),
  });

  let data: Partial<ViberReply> = {};
  for (const message of viberMessages(text, filled.fileUrl, file)) {
    data = await post({
      message,
      receivers,
      sender,
      token,
      signal,
      policy,
    });
  }

  const failed = (
    (data.failed_list ?? []) as {
      receiver: string;
      status: number;
      status_message: string;
    }[]
  ).map((failed) => ({ receiver: failed.receiver, reason: reason(failed.status, failed.status_message) }));
  if (failed.length && failed.length === receivers.length) {
    throw new Error(`Viber couldn't deliver to anyone. The first: ${failed[0].reason}`);
  }

  const result = { messageToken: String(data.message_token), sent: receivers.length - failed.length, failed };

  return {
    text: JSON.stringify(result, null, 2),
    meta: { sent: result.sent, failed: failed.length, ...attachmentMeta(file) },
  };
}
