import { json } from "@sveltejs/kit";
import { readJson } from "#lib/server/http/request-body.ts";
import { sendTestMessage } from "#lib/server/nodes/messaging/test-message.ts";
import { canSendTestMessage } from "#lib/common/messaging/test-message.ts";
import { errorJson } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/** How long a test message may take. */
const TIMEOUT_MS = 30_000;

/**
 * Sends a fixed test message with a messaging node's settings: { kind, config }. Needs the same access
 * as running a workflow, which could send the same message.
 */
export const POST: RequestHandler = async ({ request }) => {
  const body = await readJson<{
    kind?: unknown;
    config?: unknown;
  }>(request);
  const { kind, config } = body ?? {};
  if (!canSendTestMessage(kind)) {
    return json({ message: "Only messaging nodes can send a test message." }, { status: 400 });
  }

  try {
    const message = await sendTestMessage(kind, config, AbortSignal.timeout(TIMEOUT_MS));
    return json({ message });
  } catch (error) {
    // A server's reply can quote what it was sent, secrets included.
    return errorJson(error, 502);
  }
};
