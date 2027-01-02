import { SECRET_PREFIX } from "#lib/common/constants";
import { messageTriggerProblem } from "#lib/common/messaging/message-trigger.ts";
import type {
  MessageTrigger,
  MessageTriggerStatus,
  Workflow,
} from "#lib/common/types";
import { receiveTelegram } from "#lib/server/messages/message-runs.ts";
import { TelegramListener } from "#lib/server/messages/telegram-listener.ts";
import { listeners, subscriptions } from "#lib/server/messages/trigger-state.ts";
import type { Subscription } from "#lib/server/messages/types.ts";
import { webhookAddress } from "#lib/server/messages/webhook-address.ts";
import { WebhookConnection } from "#lib/server/messages/webhook-connection.ts";
import { WEBHOOK_SERVICES } from "#lib/server/messages/webhooks";
import { requireSecret } from "#lib/server/security";
import { listWorkflows } from "#lib/server/storage/workflows.ts";

/** Listens with every bot that some workflow uses, and with no other. */
function syncListeners() {
  const needed = new Set([...subscriptions.values()].flatMap(({ token }) => token ?? []));

  for (const [token, listener] of listeners) {
    if (!needed.has(token)) {
      listener.stop();
      listeners.delete(token);
    }
  }

  for (const token of needed) {
    if (!listeners.has(token)) {
      listeners.set(token, new TelegramListener(token, (message) => receiveTelegram(token, message)));
    }
  }
}

function endSubscription(workflowId: string) {
  for (const run of subscriptions.get(workflowId)?.running ?? []) {
    run.abort();
  }

  subscriptions.get(workflowId)?.connection?.stop();
  subscriptions.delete(workflowId);
}

/** What a trigger gets its messages with: a bot's token or a connection, or why it can't. */
function sourceFor(trigger: MessageTrigger): Pick<Subscription, "token" | "connection" | "problem"> {
  const problem = messageTriggerProblem(trigger);
  if (problem) {
    return { problem };
  }

  try {
    if (trigger.service === "telegram") {
      return { token: requireSecret(trigger.tokenSecret, "bot token"), problem };
    }

    const service = WEBHOOK_SERVICES[trigger.service];

    // Without the key nothing it sends can be trusted, so that's checked first.
    service.signingKey(trigger);

    return { connection: new WebhookConnection(service, trigger), problem };
  } catch (error) {
    return { problem: (error as Error).message };
  }
}

/**
 * Starts, changes or stops listening for a workflow to match its saved message trigger. Turning it off stops
 * its runs under way; other changes leave them be.
 */
export function syncMessageTrigger(workflow: Workflow): void {
  const trigger = workflow.messages;
  if (!trigger?.enabled) {
    return stopMessageTrigger(workflow.id);
  }

  const before = subscriptions.get(workflow.id);

  before?.connection?.stop();
  subscriptions.set(workflow.id, {
    workflowName: workflow.name,
    trigger,
    ...sourceFor(trigger),
    running: before?.running ?? new Set(),
    ignored: new Map(),
  });
  syncListeners();
}

/** Stops listening for a workflow, and its runs under way (also when it's deleted). */
export function stopMessageTrigger(workflowId: string): void {
  endSubscription(workflowId);
  syncListeners();
}

/** Stops every listener and every run a message started (when the server stops). */
export function stopAllMessageTriggers(): void {
  for (const workflowId of [...subscriptions.keys()]) {
    endSubscription(workflowId);
  }

  syncListeners();
}

/** Starts listening for every saved workflow with a message trigger. Called once when the server starts. */
export async function startMessageTriggers(): Promise<void> {
  for (const workflow of await listWorkflows()) {
    syncMessageTrigger(workflow);
  }

  if (subscriptions.size) {
    console.log(`Listening for messages for ${subscriptions.size} workflow${subscriptions.size === 1 ? "" : "s"}.`);
  }
}

/** Connects the triggers that use a secret again once it has changed, and those that had a problem. */
export async function syncTriggersUsing(variable: string): Promise<void> {
  const name = variable.slice(SECRET_PREFIX.length);
  // Messenger and Teams are signed with the connected app's secret, which the trigger doesn't name.
  const isApp = /_CLIENT_(ID|SECRET)$/.test(name);

  for (const workflow of await listWorkflows()) {
    const trigger = workflow.messages;
    const names = [trigger?.tokenSecret.trim(), trigger?.appSecret.trim()];
    if (
      isApp ||
      names.includes(name) ||
      subscriptions.get(workflow.id)?.problem
    ) {
      syncMessageTrigger(workflow);
    }
  }
}

/** How a workflow's message trigger is doing. */
export function messageTriggerStatus(workflowId: string): MessageTriggerStatus {
  const subscription = subscriptions.get(workflowId);
  if (!subscription) {
    return { state: "off", ignored: [] };
  }

  const ignored = [...subscription.ignored].map(([chat, name]) => ({ chat, name })).reverse();
  const webhook = webhookStatus(subscription);
  const source = subscription.connection ?? (subscription.token ? listeners.get(subscription.token) : undefined);

  return {
    ...(source?.status ?? { state: "failed", error: subscription.problem }),
    service: subscription.trigger.service,
    ...(webhook ? { webhook } : {}),
    ignored,
  };
}

/** What to enter at the service for its messages to arrive, and whether any have. */
function webhookStatus({
  trigger,
  connection,
}: Subscription): MessageTriggerStatus["webhook"] {
  if (trigger.service === "telegram" || !connection) {
    return undefined;
  }

  const verifyToken = WEBHOOK_SERVICES[trigger.service].verifyToken?.(trigger);

  return {
    address: webhookAddress(trigger.service),
    received: connection.received,
    ...(verifyToken ? { verifyToken } : {}),
  };
}
