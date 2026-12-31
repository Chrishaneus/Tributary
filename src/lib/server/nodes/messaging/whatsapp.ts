// WhatsApp, through Meta's WhatsApp Business Platform (Cloud API), with an access token kept as a secret,
// such as a system user's token, which doesn't expire. Checked against Meta's documentation in December
// 2026.
import { errorDetail, readReply } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { GRAPH_VERSION } from "#lib/server/accounts/providers.ts";
import { guardedFetch } from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";
import { whatsappNumber } from "#lib/common/messaging.ts";
import { WHATSAPP_TEXT_LIMIT } from "#lib/common/constants/messaging.ts";
import type { WhatsAppConfig } from "#lib/common/types.ts";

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

/** Sends a WhatsApp message: free text inside the 24-hour window, or an approved template at any time. */
export async function runWhatsApp({
  config,
  filled,
  signal,
  policy,
}: {
  config: WhatsAppConfig;
  filled: {
    to: string;
    text: string;
    params: string;
  };
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const token = requireSecret(config.tokenSecret, "access token");
  const from = config.phoneNumberId.trim();
  if (!/^\d+$/.test(from)) {
    throw new Error("Enter the phone number id (a number, from the app's WhatsApp settings).");
  }

  const to = whatsappNumber(filled.to);
  if (!to) {
    throw new Error("Give the recipient's number with its country code, such as +44 7700 900123.");
  }

  let message: Record<string, unknown>;
  if (config.mode === "template") {
    const name = config.template.trim();
    if (!name) {
      throw new Error("Enter the template's name.");
    }

    const values = filled.params.split("\n").map((value) => value.trim());
    while (values.length && !values[values.length - 1]) {
      values.pop();
    }

    message = {
      type: "template",
      template: {
        name,
        language: { code: config.language.trim() || "en_US" },
        ...(values.length
          ? { components: [{ type: "body", parameters: values.map((text) => ({ type: "text", text })) }] }
          : {}),
      },
    };
  } else {
    const body = filled.text.trim();
    if (!body) {
      throw new Error("The message is empty.");
    }

    if ([...body].length > WHATSAPP_TEXT_LIMIT) {
      throw new Error(
        `WhatsApp messages can be at most ${WHATSAPP_TEXT_LIMIT} characters; this one has ${[...body].length}.`,
      );
    }

    message = { type: "text", text: { body, preview_url: /https?:\/\//.test(body) } };
  }

  const response = await guardedFetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${from}/messages`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        ...message,
      }),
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

    throw new Error(`WhatsApp refused the message (${response.status}): ${detail}${hint ? ` ${hint}` : ""}`);
  }

  const id = (data.messages as { id: string }[] | undefined)?.[0]?.id;
  const whatsAppId = (data.contacts as { wa_id: string }[] | undefined)?.[0]?.wa_id ?? to;

  return {
    text: JSON.stringify(
      {
        messageId: id,
        to: whatsAppId,
      },
      null,
      2,
    ),
    meta: { to: whatsAppId, messageId: id },
  };
}
