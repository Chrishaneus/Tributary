import type { IncomingMessage, Subscription } from "#lib/server/messages/types.ts";
import { listedChats, messageTriggerProblem } from "#lib/common/message-trigger.ts";
import type { MessageTriggerStatus, Workflow } from "#lib/common/types";
import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { TelegramListener } from "#lib/server/messages/telegram-listener.ts";
import { replyTo } from "#lib/server/messages/telegram-reply.ts";
import { automaticRunSignal } from "#lib/server/run-time-limit.ts";
import { hideSecrets, requireSecret } from "#lib/server/security";
import { loadSavedWorkflow } from "#lib/server/storage/load-workflow.ts";
import { listWorkflows } from "#lib/server/storage/workflows.ts";

/** How many runs one workflow's messages can have under way; more messages are passed over. */
const MAX_RUNNING = 20;
/** How many unlisted chats the side panel shows. */
const MAX_IGNORED = 5;
/** What Telegram sends when a person opens the bot for the first time. */
const START_COMMAND = /^\/start(@\w+)?$/;

interface Triggers {
  /** By workflow id. */
  subscriptions: Map<string, Subscription>;
  /** By bot token. */
  listeners: Map<string, TelegramListener>;
}

/** Kept on globalThis so a dev-server reload doesn't start a second listener for a bot. */
const { subscriptions, listeners } = ((globalThis as { __messageTriggers?: Triggers }).__messageTriggers ??= {
  subscriptions: new Map(),
  listeners: new Map(),
});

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
      listeners.set(token, new TelegramListener(token, (message) => receive(token, message)));
    }
  }
}

function endSubscription(workflowId: string) {
  for (const run of subscriptions.get(workflowId)?.running ?? []) {
    run.abort();
  }

  subscriptions.delete(workflowId);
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

  let token: string | undefined;
  let problem = messageTriggerProblem(trigger);
  if (!problem) {
    try {
      token = requireSecret(trigger.tokenSecret, "bot token");
    } catch (error) {
      problem = (error as Error).message;
    }
  }

  const before = subscriptions.get(workflow.id);

  subscriptions.set(workflow.id, {
    workflowName: workflow.name,
    trigger,
    token,
    problem,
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

/** How a workflow's message trigger is doing. */
export function messageTriggerStatus(workflowId: string): MessageTriggerStatus {
  const subscription = subscriptions.get(workflowId);
  if (!subscription) {
    return { state: "off", ignored: [] };
  }

  const ignored = [...subscription.ignored].map(([chat, name]) => ({ chat, name })).reverse();
  const listener = subscription.token ? listeners.get(subscription.token) : undefined;

  return listener ? { ...listener.status, ignored } : { state: "failed", error: subscription.problem, ignored };
}

/** Starts a run of each workflow that listens with this bot and takes messages from this chat. */
function receive(
  token: string,
  message: IncomingMessage,
) {
  for (const [workflowId, subscription] of subscriptions) {
    if (subscription.token !== token) {
      continue;
    }

    const { trigger, ignored, running, workflowName } = subscription;
    if (trigger.from === "listed" && !listedChats(trigger.chats).includes(message.chat)) {
      noteIgnored(ignored, message);
      continue;
    }

    if (!message.text || START_COMMAND.test(message.text)) {
      continue;
    }

    if (running.size >= MAX_RUNNING) {
      console.warn(`Passed over a message for "${workflowName}": ${MAX_RUNNING} of its runs are still going.`);
      continue;
    }

    void runForMessage(workflowId, subscription, message);
  }
}

function noteIgnored(
  ignored: Subscription["ignored"],
  {
    chat,
    chatName,
  }: IncomingMessage,
) {
  // Deleted first, so the chat moves to the end.
  ignored.delete(chat);
  ignored.set(chat, chatName);
  if (ignored.size > MAX_IGNORED) {
    ignored.delete(ignored.keys().next().value!);
  }
}

/** Runs the saved workflow for a message and answers it. Problems are logged: no one is watching. */
async function runForMessage(
  workflowId: string,
  subscription: Subscription,
  message: IncomingMessage,
) {
  const { running, trigger, token, workflowName } = subscription;
  const controller = new AbortController();

  running.add(controller);

  try {
    const answer = await resultFor(workflowId, message, controller.signal);
    if (trigger.reply && !controller.signal.aborted) {
      await replyTo(message, answer, token!);
    }
  } catch (error) {
    console.error(`A message's run of "${workflowName}" failed:`, hideSecrets((error as Error).message));
  } finally {
    running.delete(controller);
  }
}

/** The run's results as text for the chat, or that it failed: why is for History, not for whoever wrote. */
async function resultFor(
  workflowId: string,
  {
    text,
    chat,
    id,
    from,
  }: IncomingMessage,
  signal: AbortSignal,
): Promise<string> {
  try {
    const workflow = await loadSavedWorkflow(workflowId);
    const summary = await runAndRecord({
      workflow,
      input: text,
      trigger: "message",
      message: { chat, id, from },
      signal: automaticRunSignal(signal),
    });
    if (summary.ok) {
      return Object.values(summary.results).filter(Boolean).join("\n\n");
    }

    throw new Error(summary.error);
  } catch (error) {
    if (!signal.aborted) {
      console.error(`A message's run of workflow ${workflowId} failed:`, hideSecrets((error as Error).message));
    }

    return "Sorry, something went wrong.";
  }
}
