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
} from "#lib/common/types";
import { isAddress } from "#lib/common/validation/setting-checks.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { MessageRun, MessageRunners } from "#lib/server/node-runners/types.ts";
import { attachmentMeta, optionalAttachment } from "#lib/server/nodes/files/attachment.ts";
import {
  runMessenger,
  runTeams,
  runTelegram,
  runViber,
  runWhatsApp,
} from "#lib/server/nodes/messaging";
import { postChatMessage } from "#lib/server/nodes/messaging/chat-webhook.ts";
import { sendEmail } from "#lib/server/nodes/messaging/email.ts";
import { networkPolicy } from "#lib/server/security";

/** The file a node sends along, if it has one. */
const fileToSend = (
  config: { file: string },
  {
    fill,
    signal,
  }: MessageRun,
) => optionalAttachment(fill(config.file), signal, networkPolicy());

async function runEmailNode(
  config: EmailConfig,
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const file = await fileToSend(config, run);
  const sent = await sendEmail(
    {
      to: fill(config.to),
      subject: fill(config.subject),
      body: fill(config.body),
      file,
      html: config.html,
      from: fill(config.from),
      smtpSecret: config.smtpSecret,
    },
    signal,
    networkPolicy(),
  );

  return {
    output: input,
    meta: { to: sent.to, subject: fill(config.subject), messageId: sent.messageId, ...attachmentMeta(file) },
  };
}

async function runTeamsNode(
  config: TeamsConfig,
  run: MessageRun,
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

  // Sending passes the input on, as with the webhook; reading and listing output what they found.
  const sends = config.action === "channel" || config.action === "reply" || config.action === "chat";
  const result = await runTeams({
    config,
    file: sends ? await fileToSend(config, run) : undefined,
    filled: {
      text: fill(config.text),
      channel: fill(config.channel),
      chat: fill(config.chat),
      message: fill(config.message),
    },
    signal,
    policy: networkPolicy(),
  });

  return { output: sends ? input : result.text, meta: result.meta };
}

async function runDiscordNode(
  config: DiscordConfig,
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const text = fill(config.text);
  const file = await fileToSend(config, run);

  await postChatMessage({
    service: "discord",
    text,
    file,
    webhookSecret: config.webhookSecret,
    signal,
    policy: networkPolicy(),
  });
  return { output: input, meta: { sent: text, ...attachmentMeta(file) } };
}

async function runSlackNode(
  config: SlackConfig,
  run: MessageRun,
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
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runWhatsApp({
    config,
    file: await fileToSend(config, run),
    filled: {
      to: fill(config.to),
      text: fill(config.text),
      params: fill(config.params),
      headerText: fill(config.headerText),
      buttons: fill(config.buttons),
    },
    signal,
    policy: networkPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runMessengerNode(
  config: MessengerConfig,
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runMessenger({
    config,
    file: config.action === "send" ? await fileToSend(config, run) : undefined,
    filled: { recipient: fill(config.recipient), text: fill(config.text) },
    signal,
    policy: networkPolicy(),
  });

  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

async function runViberNode(
  config: ViberConfig,
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const fileUrl = fill(config.file).trim();
  if (fileUrl && !isAddress(fileUrl)) {
    throw new Error("Viber fetches the file itself, so give a public https:// address.");
  }

  const result = await runViber({
    config,
    filled: { receivers: fill(config.receivers), text: fill(config.text), fileUrl },
    // Viber wants to know the size and type of what it fetches.
    file: await fileToSend(config, run),
    signal,
    policy: networkPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runTelegramNode(
  config: TelegramConfig,
  run: MessageRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runTelegram({
    config,
    file: config.action === "send" ? await fileToSend(config, run) : undefined,
    filled: { chatId: fill(config.chatId), text: fill(config.text), replyTo: fill(config.replyTo) },
    signal,
    policy: networkPolicy(),
  });

  // A sent message passes the input on, like the other messaging nodes; reading outputs the messages.
  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

export const messagingRunners: MessageRunners = {
  slack: runSlackNode,
  discord: runDiscordNode,
  teams: runTeamsNode,
  telegram: runTelegramNode,
  whatsapp: runWhatsAppNode,
  messenger: runMessengerNode,
  viber: runViberNode,
  email: runEmailNode,
};
