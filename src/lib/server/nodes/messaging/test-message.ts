// "Send a test message" from a messaging node's menu: sends a fixed message with the node's settings, so
// they can be checked without running the workflow. It really sends, so the editor asks first.
import { planTestMessage } from "#lib/common/messaging/test-message.ts";
import type { NodeConfigMap, TestMessageKind } from "#lib/common/types";
import { messagingRunners } from "#lib/server/node-runners/messaging.ts";
import { parseConfig } from "#lib/server/workflow-schema.ts";

/** Sends the test message. Returns what was done, for the editor to show. */
export async function sendTestMessage<K extends TestMessageKind>(
  kind: K,
  settings: unknown,
  signal: AbortSignal,
): Promise<string> {
  const plan = planTestMessage(kind, parseConfig(kind, settings, "config") as NodeConfigMap[K]);
  if ("problem" in plan) {
    throw new Error(`${plan.problem}.`);
  }

  // Nothing is left to fill in: the plan has no placeholders.
  await messagingRunners[kind](plan.config, {
    input: "",
    signal,
    fill: (text) => text,
  });

  return `Sent a test message to ${plan.target}.`;
}
