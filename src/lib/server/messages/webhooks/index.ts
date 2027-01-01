import type { WebhookServiceName } from "#lib/common/types";
import type { WebhookService } from "#lib/server/messages/types.ts";
import { messengerWebhook } from "#lib/server/messages/webhooks/messenger.ts";
import { viberWebhook } from "#lib/server/messages/webhooks/viber.ts";
import { whatsappWebhook } from "#lib/server/messages/webhooks/whatsapp.ts";

/** The services that send messages to this app's public address. */
export const WEBHOOK_SERVICES: Record<WebhookServiceName, WebhookService> = {
  whatsapp: whatsappWebhook,
  messenger: messengerWebhook,
  viber: viberWebhook,
};

export const isWebhookService = (name: string): name is WebhookServiceName => Object.hasOwn(WEBHOOK_SERVICES, name);
