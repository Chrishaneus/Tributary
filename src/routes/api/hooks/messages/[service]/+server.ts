import { receiveDelivery, verifiesWebhook } from "#lib/server/messages/webhook-deliveries.ts";
import { isWebhookService, WEBHOOK_SERVICES } from "#lib/server/messages/webhooks";
import type { RequestHandler } from "./$types";
import { error, text } from "@sveltejs/kit";

/** Meta's check of the address when it's entered in an app: the challenge goes back if the verify token is right. */
export const GET: RequestHandler = ({
  params,
  url,
}) => {
  if (!isWebhookService(params.service)) {
    error(404, "Not found");
  }

  const token = url.searchParams.get("hub.verify_token") ?? "";
  if (url.searchParams.get("hub.mode") !== "subscribe" || !verifiesWebhook(params.service, token)) {
    error(403, "Not allowed");
  }

  // Said to be plain text, so a browser never reads what was sent in as a page.
  return text(url.searchParams.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
};

/**
 * Takes the messages a service sends, if its signature is right. It answers at once, before the runs that the
 * messages start: the services send a message again when the answer takes long.
 */
export const POST: RequestHandler = async ({
  params,
  request,
}) => {
  if (!isWebhookService(params.service)) {
    error(404, "Not found");
  }

  const taken = receiveDelivery(params.service, {
    body: new Uint8Array(await request.arrayBuffer()),
    signature: request.headers.get(WEBHOOK_SERVICES[params.service].signatureHeader),
  });
  if (!taken) {
    error(403, "Not allowed");
  }

  return text("");
};
