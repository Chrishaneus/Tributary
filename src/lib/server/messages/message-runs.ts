// What a message does once it has arrived: a run of the workflow, and the answer.
import type { IncomingMessage, Subscription } from "#lib/server/messages/types.ts";
import { listedChats } from "#lib/common/messaging/message-trigger.ts";
import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { inMessages } from "#lib/server/messages/message-parts.ts";
import { replyTo } from "#lib/server/messages/telegram-reply.ts";
import { subscriptions } from "#lib/server/messages/trigger-state.ts";
import { WEBHOOK_SERVICES } from "#lib/server/messages/webhooks";
import { automaticRunSignal } from "#lib/server/engine/run-time-limit.ts";
import { hideSecrets } from "#lib/server/security";
import { loadSavedWorkflow } from "#lib/server/storage/load-workflow.ts";

/** How many runs one workflow's messages can have under way; more messages are passed over. */
const MAX_RUNNING = 20;
/** How many unlisted chats the side panel shows. */
const MAX_IGNORED = 5;
/** What Telegram sends when a person opens the bot for the first time. */
const START_COMMAND = /^\/start(@\w+)?$/;
const SEND_LIMIT_MS = 30_000;

/** Passes a Telegram bot's message to each workflow that listens with the bot. */
export function receiveTelegram(
  token: string,
  message: IncomingMessage,
) {
  for (const [workflowId, subscription] of subscriptions) {
    if (subscription.token === token) {
      receive(workflowId, message);
    }
  }
}

/** Starts a run of a workflow for a message, if it takes messages from this chat. */
export function receive(
  workflowId: string,
  message: IncomingMessage,
) {
  const subscription = subscriptions.get(workflowId);
  if (!subscription) {
    return;
  }

  const { trigger, ignored, running, workflowName } = subscription;
  if (trigger.from === "listed" && !listedChats(trigger.chats).includes(message.chat)) {
    noteIgnored(ignored, message);
    return;
  }

  if (
    !message.text ||
    (trigger.service === "telegram" && START_COMMAND.test(message.text))
  ) {
    return;
  }

  if (running.size >= MAX_RUNNING) {
    console.warn(`Passed over a message for "${workflowName}": ${MAX_RUNNING} of its runs are still going.`);
    return;
  }

  void runForMessage(workflowId, subscription, message);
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
  const { running, trigger, workflowName } = subscription;
  const controller = new AbortController();

  running.add(controller);

  try {
    const answer = await resultFor(workflowId, message, controller.signal);
    if (trigger.reply && !controller.signal.aborted) {
      await sendAnswer(subscription, message, answer);
    }
  } catch (error) {
    console.error(`A message's run of "${workflowName}" failed:`, hideSecrets((error as Error).message));
  } finally {
    running.delete(controller);
  }
}

/** Sends a run's result to the chat its message came from. */
async function sendAnswer(
  {
    trigger,
    token,
    connection,
  }: Subscription,
  message: IncomingMessage,
  answer: string,
) {
  if (trigger.service === "telegram") {
    return replyTo(message, answer, token!);
  }

  const { send, textLimit } = WEBHOOK_SERVICES[trigger.service];
  for (const text of inMessages(answer, textLimit)) {
    await send({
      trigger,
      chat: message.chat,
      text,
      bot: connection?.status.bot,
      signal: AbortSignal.timeout(SEND_LIMIT_MS),
    });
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
