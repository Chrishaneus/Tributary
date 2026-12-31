// Runs the kinds that send messages.
import type {
  DiscordConfig,
  EmailConfig,
  MessengerConfig,
  SlackConfig,
  TeamsConfig,
  TelegramConfig,
  ViberConfig,
  WhatsAppConfig,
} from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import { postChatMessage } from "#lib/server/nodes/chat-webhook.ts";
import { runMessenger } from "#lib/server/nodes/messaging/messenger.ts";
import { runTeams } from "#lib/server/nodes/messaging/teams.ts";
import { runTelegram } from "#lib/server/nodes/messaging/telegram.ts";
import { runViber } from "#lib/server/nodes/messaging/viber.ts";
import { runWhatsApp } from "#lib/server/nodes/messaging/whatsapp.ts";
import { sendEmail } from "#lib/server/nodes/email.ts";

async function runEmailNode(
  config: EmailConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const sent = await sendEmail(
    {
      to: fill(config.to),
      subject: fill(config.subject),
      body: fill(config.body),
      html: config.html,
      from: fill(config.from),
      smtpSecret: config.smtpSecret,
    },
    signal,
    networkPolicy(),
  );

  return { output: input, meta: { to: sent.to, subject: fill(config.subject), messageId: sent.messageId } };
}

async function runTeamsNode(
  config: TeamsConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  if (config.via === "webhook") {
    const text = fill(config.text);

    await postChatMessage({
      service: "teams",
      text,
      webhookSecret: config.webhookSecret,
      signal,
      policy: networkPolicy(),
    });
    return { output: input, meta: { sent: text } };
  }

  const result = await runTeams({
    config,
    filled: {
      text: fill(config.text),
      channel: fill(config.channel),
      chat: fill(config.chat),
      message: fill(config.message),
    },
    signal,
    policy: networkPolicy(),
  });

  // Sending passes the input on, as with the webhook; reading and listing output what they found.
  const sends = config.action === "channel" || config.action === "reply" || config.action === "chat";

  return { output: sends ? input : result.text, meta: result.meta };
}

async function runDiscordNode(
  config: DiscordConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const text = fill(config.text);

  await postChatMessage({
    service: "discord",
    text,
    webhookSecret: config.webhookSecret,
    signal,
    policy: networkPolicy(),
  });
  return { output: input, meta: { sent: text } };
}

async function runSlackNode(
  config: SlackConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const text = fill(config.text);

  await postChatMessage({
    service: "slack",
    text,
    webhookSecret: config.webhookSecret,
    signal,
    policy: networkPolicy(),
  });
  return { output: input, meta: { sent: text } };
}

async function runWhatsAppNode(
  config: WhatsAppConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runWhatsApp({
    config,
    filled: { to: fill(config.to), text: fill(config.text), params: fill(config.params) },
    signal,
    policy: networkPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runMessengerNode(
  config: MessengerConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runMessenger({
    config,
    filled: { recipient: fill(config.recipient), text: fill(config.text) },
    signal,
    policy: networkPolicy(),
  });

  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

async function runViberNode(
  config: ViberConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runViber({
    config,
    filled: { receivers: fill(config.receivers), text: fill(config.text) },
    signal,
    policy: networkPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runTelegramNode(
  config: TelegramConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runTelegram({
    config,
    filled: { chatId: fill(config.chatId), text: fill(config.text), replyTo: fill(config.replyTo) },
    signal,
    policy: networkPolicy(),
  });

  // A sent message passes the input on, like the other messaging nodes; reading outputs the messages.
  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

export const messagingRunners: RunnersOf<
  "slack" | "discord" | "teams" | "telegram" | "whatsapp" | "messenger" | "viber" | "email"
> = {
  slack: runSlackNode,
  discord: runDiscordNode,
  teams: runTeamsNode,
  telegram: runTelegramNode,
  whatsapp: runWhatsAppNode,
  messenger: runMessengerNode,
  viber: runViberNode,
  email: runEmailNode,
};
