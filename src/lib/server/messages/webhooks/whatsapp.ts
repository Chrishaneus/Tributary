// WhatsApp messages, from the webhook of a Meta app that has the WhatsApp product. Checked against Meta's
// documentation in January 2027.
import type { DeliveredMessage, WebhookService } from "#lib/server/messages/types.ts";
import { NODE_DEFAULTS, WHATSAPP_TEXT_LIMIT } from "#lib/common/constants";
import type { MessageTrigger } from "#lib/common/types";
import { GRAPH_VERSION } from "#lib/server/accounts";
import { errorDetail, hideValue, jsonFields, readReply } from "#lib/server/http-reply.ts";
import { metaVerifyToken } from "#lib/server/messages/webhook-signature.ts";
import { runWhatsApp } from "#lib/server/nodes/messaging";
import { guardedFetch, networkPolicy, requireSecret } from "#lib/server/security";

interface WhatsAppMessage {
  id: string;
  /** The sender's number; missing when they hide it behind a username. */
  from?: string;
  /** The sender's id for this business. */
  from_user_id?: string;
  /** In seconds since 1970. */
  timestamp: string;
  text?: { body?: string };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string };
  button?: { text?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

interface Contact {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string };
}

/** The parts of a webhook call this reads. */
interface Notification {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Contact[];
        messages?: WhatsAppMessage[];
      };
    }[];
  }[];
}

/** What the person wrote: the text, a file's caption, or the button or list row they chose. */
const textOf = ({
  text,
  image,
  video,
  document,
  button,
  interactive,
}: WhatsAppMessage): string =>
  text?.body ??
  (image ?? video ?? document)?.caption ??
  button?.text ??
  (interactive?.button_reply ?? interactive?.list_reply)?.title ??
  "";

function delivered(
  message: WhatsAppMessage,
  contacts: Contact[],
): Omit<DeliveredMessage, "inbox"> {
  const { from, from_user_id: userId } = message;
  const contact = contacts.find(
    ({ wa_id, user_id }) => (from !== undefined && wa_id === from) || (userId !== undefined && user_id === userId),
  );
  const chat = from ?? userId ?? "";
  const name = contact?.profile?.name || chat;

  return {
    message: { chat, id: message.id, from: name, text: textOf(message).trim(), chatName: name },
    sentAt: Number(message.timestamp) * 1000,
  };
}

const appSecret = (trigger: MessageTrigger) => requireSecret(trigger.appSecret, "Meta app's secret");

export const whatsappWebhook: WebhookService = {
  signatureHeader: "x-hub-signature-256",
  textLimit: WHATSAPP_TEXT_LIMIT,
  signingKey: appSecret,
  verifyToken: (trigger) => metaVerifyToken(appSecret(trigger)),
  inbox: ({ phoneNumberId }) => phoneNumberId.trim(),

  read(body) {
    const { object, entry = [] } = jsonFields<Notification>(body);
    if (object !== "whatsapp_business_account") {
      return [];
    }

    return entry
      .flatMap(({ changes = [] }) => changes)
      .flatMap(({ field, value }) =>
        field === "messages"
          ? (value?.messages ?? []).map((message) => ({
              ...delivered(message, value?.contacts ?? []),
              inbox: value?.metadata?.phone_number_id ?? "",
            }))
          : [],
      );
  },

  async connect(
    trigger,
    signal,
  ) {
    const token = requireSecret(trigger.tokenSecret, "access token");
    const response = await guardedFetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${trigger.phoneNumberId.trim()}?fields=display_phone_number,verified_name`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
        signal,
      },
      networkPolicy(),
    );
    const reply = await readReply(response);
    if (!response.ok) {
      throw new Error(
        `WhatsApp refused the phone number id or access token (${response.status}): ${hideValue(errorDetail(reply), token)}`,
      );
    }

    return [reply.data.verified_name, reply.data.display_phone_number].filter(Boolean).join(", ");
  },

  send: ({
    trigger,
    chat,
    text,
    signal,
  }) =>
    runWhatsApp({
      config: {
        ...NODE_DEFAULTS.whatsapp.config,
        tokenSecret: trigger.tokenSecret,
        phoneNumberId: trigger.phoneNumberId,
      },
      filled: { to: chat, text, params: "", headerText: "", buttons: "" },
      signal,
      policy: networkPolicy(),
    }),
};
