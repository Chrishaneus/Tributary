// What the services send to this app's public address: whether it's from them, and the messages in it.
import type {
  DeliveredMessage,
  Delivery,
  IncomingMessage,
} from "#lib/server/messages/types.ts";
import type { WebhookServiceName } from "#lib/common/types";
import { receive } from "#lib/server/messages/message-runs.ts";
import { delivered, subscriptions } from "#lib/server/messages/trigger-state.ts";
import { isSigned } from "#lib/server/messages/webhook-signature.ts";
import { WEBHOOK_SERVICES } from "#lib/server/messages/webhooks";
import { safeEqual } from "#lib/server/security";

/**
 * Older messages from a webhook are passed over. The services send again what they couldn't deliver, for up to a
 * week, and an answer to a message of days ago would only confuse.
 */
const MAX_AGE_MS = 10 * 60_000;

/** The workflows whose trigger gets its messages from this service's webhook. */
const connectedTo = (service: WebhookServiceName) =>
  [...subscriptions].filter(([, { trigger, connection }]) => connection && trigger.service === service);

/** Whether a verify token is that of a trigger that's on. */
export const verifiesWebhook = (
  service: WebhookServiceName,
  token: string,
): boolean =>
  connectedTo(service).some(([, { trigger }]) => {
    const expected = WEBHOOK_SERVICES[service].verifyToken?.(trigger);

    return expected !== undefined && safeEqual(token, expected);
  });

/**
 * Takes what a service sent, and starts runs for the messages in it. Returns false when no trigger that's on
 * has the key it was signed with, so it may not be from the service.
 */
export function receiveDelivery(
  service: WebhookServiceName,
  delivery: Delivery,
): boolean {
  const { signingKey, read, inbox } = WEBHOOK_SERVICES[service];
  const signedFor = connectedTo(service).filter(([, { trigger }]) => isSigned(delivery, signingKey(trigger)));
  if (!signedFor.length) {
    return false;
  }

  const messages = read(new TextDecoder().decode(delivery.body));
  for (const [workflowId, { trigger, connection }] of signedFor) {
    const own = inbox ? messages.filter((message) => message.inbox === inbox(trigger)) : messages;

    connection!.received ||= own.length > 0;
    for (const message of own) {
      if (isNew(workflowId, message)) {
        void receiveNamed(workflowId, service, message.message);
      }
    }
  }

  return true;
}

/** Whether a message is recent and the workflow hasn't had it; remembers that it has now. */
function isNew(
  workflowId: string,
  {
    message,
    sentAt,
  }: DeliveredMessage,
): boolean {
  const oldest = Date.now() - MAX_AGE_MS;
  for (const [key, at] of delivered) {
    if (at < oldest) {
      delivered.delete(key);
    }
  }

  const key = `${workflowId} ${message.id}`;
  // Also when the time is missing.
  if (!(sentAt >= oldest)) {
    console.warn(`Passed over a message for workflow ${workflowId}: it's more than ten minutes old.`);
    return false;
  }

  if (delivered.has(key)) {
    return false;
  }

  delivered.set(key, sentAt);

  return true;
}

/** Looks up the sender's name first, for a service that doesn't send it along. */
async function receiveNamed(
  workflowId: string,
  service: WebhookServiceName,
  message: IncomingMessage,
) {
  const subscription = subscriptions.get(workflowId);
  const name = subscription && (await WEBHOOK_SERVICES[service].senderName?.(subscription.trigger, message.chat));

  receive(workflowId, name ? { ...message, from: name, chatName: name } : message);
}
