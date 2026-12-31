import { json } from "@sveltejs/kit";
import { readJson } from "#lib/server/request-body.ts";
import { sendTestMessage, TEST_MESSAGE_KINDS, type TestMessageKind } from "#lib/server/nodes/test-message.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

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
  if (!TEST_MESSAGE_KINDS.includes(body?.kind as TestMessageKind)) {
    return json({ message: "Only Slack, Discord, Teams and Email nodes can send a test message." }, { status: 400 });
  }

  try {
    const message = await sendTestMessage({
      kind: body.kind as TestMessageKind,
      config: body.config,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      policy: networkPolicy(),
    });
    return json({ message });
  } catch (error) {
    // A server's reply can quote what it was sent, secrets included.
    return json({ message: hideSecrets((error as Error).message) }, { status: 502 });
  }
};
