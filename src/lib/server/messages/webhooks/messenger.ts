// Messages to a Facebook Page, from the webhook of the Meta app its account was connected with. Checked
// against Meta's documentation in January 2027.
import type { WebhookService } from "#lib/server/messages/types.ts";
import { MESSENGER_TEXT_LIMIT, NODE_DEFAULTS } from "#lib/common/constants";
import { accountCall, appCredentials, PROVIDERS } from "#lib/server/accounts";
import { jsonFields } from "#lib/server/http-reply.ts";
import { metaVerifyToken } from "#lib/server/messages/webhook-signature.ts";
import { runMessenger } from "#lib/server/nodes/messaging";
import { GRAPH, metaPage } from "#lib/server/nodes/social";
import { networkPolicy } from "#lib/server/security";

const NAME_LIMIT_MS = 5000;

/** The parts of a webhook call this reads. */
interface Notification {
  object?: string;
  entry?: {
    messaging?: {
      sender?: { id?: string };
      recipient?: { id?: string };
      /** In milliseconds since 1970. */
      timestamp?: number;
      message?: {
        mid?: string;
        text?: string;
        /** Set on what the Page itself wrote. */
        is_echo?: boolean;
      };
    }[];
  }[];
}

const appSecret = () => appCredentials(PROVIDERS.meta).clientSecret;

export const messengerWebhook: WebhookService = {
  signatureHeader: "x-hub-signature-256",
  textLimit: MESSENGER_TEXT_LIMIT,
  signingKey: appSecret,
  verifyToken: () => metaVerifyToken(appSecret()),
  inbox: ({ page }) => page,

  read(body) {
    const { object, entry = [] } = jsonFields<Notification>(body);
    if (object !== "page") {
      return [];
    }

    return entry
      .flatMap(({ messaging = [] }) => messaging)
      .flatMap(({ sender, recipient, timestamp, message }) =>
        sender?.id && message?.mid && !message.is_echo
          ? [
              {
                message: {
                  chat: sender.id,
                  id: message.mid,
                  from: sender.id,
                  text: (message.text ?? "").trim(),
                  chatName: sender.id,
                },
                inbox: recipient?.id ?? "",
                sentAt: timestamp ?? 0,
              },
            ]
          : [],
      );
  },

  /** Asks Meta for the Page's messages, next to whatever else the app already gets from the Page. */
  async connect(
    trigger,
    signal,
  ) {
    const { clientId } = appCredentials(PROVIDERS.meta);
    const page = await metaPage(trigger.account, trigger.page);
    const call = (
      init: Parameters<typeof accountCall>[0]["init"],
      what: string,
    ) =>
      accountCall({
        token: page.accessToken,
        url: `${GRAPH}/${page.id}/subscribed_apps`,
        init,
        policy: networkPolicy(),
        signal,
        what,
      });

    const { data } = await call({}, "Reading which apps get the Page's messages");
    const apps = (data.data ?? []) as {
      id: string;
      subscribed_fields?: string[];
    }[];
    const fields = apps.find(({ id }) => id === clientId)?.subscribed_fields ?? [];
    if (!fields.includes("messages")) {
      await call(
        {
          method: "POST",
          form: { subscribed_fields: [...fields, "messages"].join(",") },
        },
        'Asking for the Page\'s messages (which needs an account connected "with Messenger")',
      );
    }

    return page.name;
  },

  /** Meta only tells names to apps it approved for that, so the id has to do otherwise. */
  async senderName(
    trigger,
    chat,
  ) {
    try {
      const page = await metaPage(trigger.account, trigger.page);
      const { data } = await accountCall({
        token: page.accessToken,
        url: `${GRAPH}/${encodeURIComponent(chat)}?fields=first_name,last_name`,
        init: {},
        policy: networkPolicy(),
        signal: AbortSignal.timeout(NAME_LIMIT_MS),
        what: "Reading the sender's name",
      });

      return [data.first_name, data.last_name].filter(Boolean).join(" ") || chat;
    } catch {
      return chat;
    }
  },

  send: ({
    trigger,
    chat,
    text,
    signal,
  }) =>
    runMessenger({
      config: { ...NODE_DEFAULTS.messenger.config, account: trigger.account, page: trigger.page },
      filled: { recipient: chat, text },
      signal,
      policy: networkPolicy(),
    }),
};
