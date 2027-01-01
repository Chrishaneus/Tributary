// WhatsApp, through Meta's WhatsApp Business Platform (Cloud API), with an access token kept as a secret,
// such as a system user's token, which doesn't expire. Checked against Meta's documentation in December
// 2026.
import { errorDetail, readReply } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { GRAPH_VERSION } from "#lib/server/accounts";
import { guardedFetch, type NetworkPolicy, requireSecret } from "#lib/server/security";
import { whatsappRecipient } from "#lib/common/messaging.ts";
import { attachmentMeta, checkAttachmentSize, uploadForm } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import { TEMPLATE_BUTTON, WHATSAPP_CAPTION_LIMIT, WHATSAPP_TEXT_LIMIT } from "#lib/common/constants";
import type { WhatsAppConfig } from "#lib/common/types";

/** What some of WhatsApp's error codes mean for the person, by code. */
const HINTS: Record<number, string> = {
  131047:
    "More than 24 hours have passed since this person last wrote, so only a template message can be sent: choose Template.",
  131030: "While the app is in development, the number must be on the phone number's list of test recipients.",
  131026: "The number can't receive the message: it may not be on WhatsApp.",
  132000: "The number of values doesn't match the template's placeholders.",
  132001: "No approved template has that name in that language.",
  132012: "A value is in the wrong format for the template.",
  133010: "The sending phone number isn't registered with the Cloud API yet.",
  190: "Check the access token: it may have expired or been revoked.",
};

interface MediaKind {
  type: "image" | "video" | "audio" | "document";
  megabytes: number;
}

const DOCUMENT: MediaKind = { type: "document", megabytes: 100 };

/** The kind of message each type of file is sent as, and its limit; any other is a document. */
const MEDIA: Record<string, MediaKind> = {
  "image/jpeg": { type: "image", megabytes: 5 },
  "image/png": { type: "image", megabytes: 5 },
  "video/mp4": { type: "video", megabytes: 16 },
  "video/3gpp": { type: "video", megabytes: 16 },
  "audio/aac": { type: "audio", megabytes: 16 },
  "audio/amr": { type: "audio", megabytes: 16 },
  "audio/mpeg": { type: "audio", megabytes: 16 },
  "audio/mp4": { type: "audio", megabytes: 16 },
  "audio/ogg": { type: "audio", megabytes: 16 },
};

/** One WhatsApp node's run: its settings, filled in, and its way of calling WhatsApp. */
interface WhatsAppRun {
  config: WhatsAppConfig;
  filled: {
    text: string;
    params: string;
    headerText: string;
    buttons: string;
  };
  file?: Attachment;
  call: (path: string, body: string | FormData) => Promise<Record<string, unknown>>;
}

/** Calls the Cloud API for the sending number. Errors say what to fix. */
const caller =
  ({
    from,
    token,
    signal,
    policy,
  }: {
    from: string;
    token: string;
    signal: AbortSignal;
    policy: NetworkPolicy;
  }): WhatsAppRun["call"] =>
  async (
    path,
    body,
  ) => {
    const response = await guardedFetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${from}/${path}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          ...(typeof body === "string" ? { "content-type": "application/json" } : {}),
        },
        body,
        signal,
      },
      policy,
    );

    const reply = await readReply(response);
    const { data } = reply;
    if (!response.ok) {
      const error = data.error as
        | {
            message?: string;
            code?: number;
            error_data?: { details?: string };
          }
        | undefined;

      const detail = error?.error_data?.details ?? errorDetail(reply);
      const hint = error?.code !== undefined ? HINTS[error.code] : undefined;
      const what = path === "media" ? "file" : "message";

      throw new Error(`WhatsApp refused the ${what} (${response.status}): ${detail}${hint ? ` ${hint}` : ""}`);
    }

    return data;
  };

/** Uploads a file, and returns the part of a message that shows it. */
async function uploadMedia(
  file: Attachment,
  call: WhatsAppRun["call"],
) {
  const { type, megabytes } = MEDIA[file.type] ?? DOCUMENT;

  checkAttachmentSize(file, "WhatsApp", megabytes);

  const { id } = await call(
    "media",
    uploadForm(
      {
        messaging_product: "whatsapp",
        type: file.type,
      },
      "file",
      file,
    ),
  );

  return { type, media: { id: String(id), ...(type === "document" ? { filename: file.name } : {}) } };
}

/** The values of a template's buttons, from lines such as "url: order-12"; a button's place is its line's. */
function buttonComponents(lines: string) {
  return lines.split("\n").flatMap((line, index) => {
    if (!line.trim()) {
      return [];
    }

    const match = line.trim().match(TEMPLATE_BUTTON);
    if (!match) {
      throw new Error(`Write each button as "url: <ending>" or "reply: <payload>"; "${line.trim()}" is neither.`);
    }

    const [, kind, value] = match;
    const isUrl = kind.toLowerCase() === "url";

    return [
      {
        type: "button",
        sub_type: isUrl ? "url" : "quick_reply",
        index: String(index),
        parameters: [isUrl ? { type: "text", text: value } : { type: "payload", payload: value }],
      },
    ];
  });
}

/** What fills the template's header: a file, a text, or nothing. */
async function headerComponents({
  filled,
  file,
  call,
}: WhatsAppRun) {
  if (file) {
    if (MEDIA[file.type]?.type === "audio") {
      throw new Error("A template's header can be a picture, a video or a document, not a sound.");
    }

    const { type, media } = await uploadMedia(file, call);

    return [{ type: "header", parameters: [{ type, [type]: media }] }];
  }

  const text = filled.headerText.trim();

  return text ? [{ type: "header", parameters: [{ type: "text", text }] }] : [];
}

async function templateMessage(run: WhatsAppRun): Promise<Record<string, unknown>> {
  const { config, filled } = run;
  const name = config.template.trim();
  if (!name) {
    throw new Error("Enter the template's name.");
  }

  const values = filled.params.split("\n").map((value) => value.trim());
  while (values.length && !values[values.length - 1]) {
    values.pop();
  }

  const buttons = buttonComponents(filled.buttons);
  const components = [
    ...(await headerComponents(run)),
    ...(values.length ? [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }] : []),
    ...buttons,
  ];

  return {
    type: "template",
    template: {
      name,
      language: { code: config.language.trim() || "en_US" },
      ...(components.length ? { components } : {}),
    },
  };
}

async function freeMessage({
  filled,
  file,
  call,
}: WhatsAppRun): Promise<Record<string, unknown>> {
  const body = filled.text.trim();
  if (!body && !file) {
    throw new Error("The message is empty.");
  }

  const limit = file ? WHATSAPP_CAPTION_LIMIT : WHATSAPP_TEXT_LIMIT;
  if ([...body].length > limit) {
    throw new Error(
      `WhatsApp ${file ? "captions" : "messages"} can be at most ${limit} characters; this one has ${[...body].length}.`,
    );
  }

  if (!file) {
    return { type: "text", text: { body, preview_url: /https?:\/\//.test(body) } };
  }

  if (body && MEDIA[file.type]?.type === "audio") {
    throw new Error("WhatsApp shows no text with a sound: clear the text, or send it with another node.");
  }

  const { type, media } = await uploadMedia(file, call);

  return { type, [type]: { ...media, ...(body ? { caption: body } : {}) } };
}

/** Sends a WhatsApp message: text or a file inside the 24-hour window, or an approved template at any time. */
export async function runWhatsApp({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: WhatsAppConfig;
  filled: WhatsAppRun["filled"] & { to: string };
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const token = requireSecret(config.tokenSecret, "access token");
  const from = config.phoneNumberId.trim();
  if (!/^\d+$/.test(from)) {
    throw new Error("Enter the phone number id (a number, from the app's WhatsApp settings).");
  }

  const recipient = whatsappRecipient(filled.to);
  if (!recipient) {
    throw new Error("Give the recipient's number with its country code, such as +44 7700 900123.");
  }

  const call = caller({
    from,
    token,
    signal,
    policy,
  });
  const run: WhatsAppRun = { config, filled, file, call };
  const message = config.mode === "template" ? await templateMessage(run) : await freeMessage(run);
  const data = await call(
    "messages",
    JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...recipient,
      ...message,
    }),
  );

  const id = (data.messages as { id: string }[] | undefined)?.[0]?.id;
  const whatsAppId = (data.contacts as { wa_id: string }[] | undefined)?.[0]?.wa_id ?? Object.values(recipient)[0];

  return {
    text: JSON.stringify(
      {
        messageId: id,
        to: whatsAppId,
      },
      null,
      2,
    ),
    meta: { to: whatsAppId, messageId: id, ...attachmentMeta(file) },
  };
}
