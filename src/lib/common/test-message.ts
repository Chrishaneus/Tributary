// "Send a test message…" on messaging nodes, for the editor, which asks first, and the server, which sends:
// what would be sent and where, or why it can't be yet.
import { TEST_MESSAGE_KINDS, TEST_MESSAGE_TEXT, TEST_MESSAGE_TITLE } from "#lib/common/constants";
import { viberReceivers } from "#lib/common/messaging.ts";
import { messagingSpecs } from "#lib/common/nodes/specs/messaging.ts";
import type { NodeConfigMap, Report, TestMessageKind, TestMessagePlan } from "#lib/common/types";
import { filled, templated } from "#lib/common/validation/setting-checks.ts";

interface Draft<K extends TestMessageKind> {
  /** The node's settings with a fixed text, since its own may use placeholders only a run fills in. */
  config: NodeConfigMap[K];
  /** Where it goes, for the question and the result. */
  target: string;
  /** The settings that say where it goes, which placeholders would leave open. */
  places?: string[];
  /** The name of the secret it needs, and what that holds. */
  secret?: [name: string, holds: string];
  /** The node is set to read or list instead of send. */
  reads?: boolean;
}

const webhook = (
  service: string,
  name: string,
) => ({
  target: `the ${service} webhook in SECRET_${name}`,
  secret: [name, "webhook URL"] as [string, string],
});

function teamsDraft(config: NodeConfigMap["teams"]): Draft<"teams"> {
  const test = { ...config, text: TEST_MESSAGE_TEXT, file: "", format: "text" as const };
  if (config.via === "webhook") {
    return { config: test, ...webhook("Teams", config.webhookSecret) };
  }

  switch (config.action) {
    case "channel":
      return { config: test, target: `the Teams channel ${config.channel}`, places: [config.channel] };
    case "chat":
      return { config: test, target: `the Teams chat ${config.chat}`, places: [config.chat] };
    case "reply":
      return {
        config: test,
        target: `the thread of the Teams message ${config.message}`,
        places: [config.message, config.channel],
      };
    default:
      return { config: test, target: "", reads: true };
  }
}

/** A template's values, one per line, with a sample for each that only a run fills in. */
const sampled = (lines: string) =>
  lines
    .split("\n")
    .map((line) => line.replace(/\{\{.*\}\}/, "test"))
    .join("\n");

function whatsappDraft(config: NodeConfigMap["whatsapp"]): Draft<"whatsapp"> {
  // A template may need its header's file; a text message doesn't.
  const file = config.mode === "template" ? config.file : "";
  const template = config.mode === "template" ? ` (the template ${config.template})` : "";

  return {
    config: {
      ...config,
      text: TEST_MESSAGE_TEXT,
      file,
      params: sampled(config.params),
      headerText: sampled(config.headerText),
      buttons: sampled(config.buttons),
    },
    target: `${config.to} on WhatsApp${template}`,
    places: [config.to, file],
    secret: [config.tokenSecret, "access token"],
  };
}

function viberDraft(config: NodeConfigMap["viber"]): Draft<"viber"> {
  const receivers = viberReceivers(config.receivers);

  return {
    config: { ...config, text: TEST_MESSAGE_TEXT, file: "" },
    target: receivers.length === 1 ? `${receivers[0]} on Viber` : `${receivers.length} people on Viber`,
    places: [config.receivers],
    secret: [config.tokenSecret, "bot token"],
  };
}

const DRAFTS: { [K in TestMessageKind]: (config: NodeConfigMap[K]) => Draft<K> } = {
  slack: (config) => ({ config: { ...config, text: TEST_MESSAGE_TEXT }, ...webhook("Slack", config.webhookSecret) }),
  discord: (config) => ({
    config: { ...config, text: TEST_MESSAGE_TEXT, file: "" },
    ...webhook("Discord", config.webhookSecret),
  }),
  teams: teamsDraft,
  telegram: (config) => ({
    // As plain text: the formats give a meaning to some of its punctuation.
    config: { ...config, text: TEST_MESSAGE_TEXT, file: "", parseMode: "none", replyTo: "" },
    target: `the Telegram chat ${config.chatId}`,
    places: [config.chatId],
    secret: [config.tokenSecret, "bot token"],
    reads: config.action !== "send",
  }),
  whatsapp: whatsappDraft,
  messenger: (config) => ({
    config: { ...config, text: TEST_MESSAGE_TEXT, file: "" },
    target: `${config.recipient} on Messenger`,
    places: [config.recipient],
    reads: config.action !== "send",
  }),
  viber: viberDraft,
  email: (config) => ({
    config: { ...config, subject: TEST_MESSAGE_TITLE, body: TEST_MESSAGE_TEXT, file: "", html: false },
    target: config.to,
    places: [config.to, config.from],
    secret: [config.smtpSecret, "SMTP URL"],
  }),
};

export const canSendTestMessage = (kind: unknown): kind is TestMessageKind =>
  TEST_MESSAGE_KINDS.includes(kind as TestMessageKind);

/** What a node's test message would be, or what keeps it from being sent. */
export function planTestMessage<K extends TestMessageKind>(
  kind: K,
  settings: NodeConfigMap[K],
): TestMessagePlan<K> {
  const { config, target, places = [], secret, reads } = DRAFTS[kind](settings);
  if (reads) {
    return { problem: "This node is set to read, not to send" };
  }

  if (secret && !filled(secret[0])) {
    return { problem: `Enter the secret that holds the ${secret[1]} first` };
  }

  if (places.some(templated)) {
    return { problem: "Where it goes, or its file, uses placeholders, which only a run fills in" };
  }

  const problems: string[] = [];
  // The table pairs each kind with its own settings; TypeScript can't follow that through the type parameter.
  const check = messagingSpecs[kind].check as (config: NodeConfigMap[K], at: Report) => void;

  check(config, (severity, message) => severity === "error" && problems.push(message));

  return problems.length ? { problem: problems[0].replace(/\.$/, "") } : { config, target: target.trim() };
}
