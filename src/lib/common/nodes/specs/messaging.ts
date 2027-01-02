// The kinds that send messages.
import {
  TELEGRAM_CAPTION_LIMIT,
  TEMPLATE_BUTTON,
  WHATSAPP_CAPTION_LIMIT,
  TEMPLATE_LANGUAGE,
  MESSENGER_TEXT_LIMIT,
  TELEGRAM_CHAT,
  TELEGRAM_TEXT_LIMIT,
  VIBER_BROADCAST_LIMIT,
  VIBER_SENDER_LIMIT,
  VIBER_TEXT_LIMIT,
  WHATSAPP_TEXT_LIMIT,
} from "#lib/common/constants";
import {
  teamsChannel,
  teamsChat,
  teamsMessage,
  viberReceivers,
  whatsappRecipient,
} from "#lib/common/messaging/recipients.ts";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import type {
  DiscordConfig,
  EmailConfig,
  MessengerConfig,
  SlackConfig,
  TeamsConfig,
  TelegramConfig,
  ViberConfig,
  WhatsAppConfig,
  Report,
} from "#lib/common/types";
import {
  checkAttachment,
  filled,
  isAddress,
  wholeNumberInRange,
  required,
  secretName,
  templated,
  tooLong,
} from "#lib/common/validation/setting-checks.ts";

/** A message needs a text, a file, or both. */
function checkTextOrFile(
  config: {
    text: string;
    file: string;
  },
  at: Report,
): void {
  if (!filled(config.text) && !filled(config.file)) {
    at("error", "Enter the message, or a file to send.");
  }

  checkAttachment(config.file, at);
}

function checkEmail(
  config: EmailConfig,
  at: Report,
): void {
  required(config.to, "Enter at least one recipient.", at);
  required(config.subject, "Enter a subject.", at);
  required(config.body, "Enter the message.", at);
  checkAttachment(config.file, at);

  secretName("SMTP", config.smtpSecret, at);
}

function checkTeams(
  config: TeamsConfig,
  at: Report,
): void {
  if (config.via === "webhook") {
    required(config.text, "Enter the message.", at);
    secretName("webhook", config.webhookSecret, at);
    return;
  }

  if (!config.account) {
    at("error", "Choose the Microsoft account to use (connect one under Settings).");
  }

  const fixed = (text: string) => text.trim() && !templated(text);
  const message = config.action === "reply" && fixed(config.message) ? teamsMessage(config.message) : null;
  if (config.action === "reply") {
    if (!config.message.trim()) {
      at("error", "Enter the link of the message to reply to.");
    } else if (fixed(config.message) && !message) {
      at("error", "The message must be its link (its ⋯ menu › Copy link) or its id.");
    }
  }

  if (
    config.action === "channel" ||
    config.action === "read-channel" ||
    (config.action === "reply" && !message?.channel)
  ) {
    if (!config.channel.trim()) {
      at("error", "Enter the channel's link (its ⋯ menu › Get link to channel).");
    } else if (fixed(config.channel) && !teamsChannel(config.channel)) {
      at("error", "The channel must be its link (its ⋯ menu › Get link to channel).");
    }
  }

  if (config.action === "chat" || config.action === "read-chat") {
    if (!config.chat.trim()) {
      at("error", "Enter the chat's link or id (list the account's chats to find it).");
    } else if (fixed(config.chat) && !teamsChat(config.chat)) {
      at("error", "The chat must be its link or its id (19:…).");
    }
  }

  if (
    config.action === "channel" ||
    config.action === "reply" ||
    config.action === "chat"
  ) {
    checkTextOrFile(config, at);
  }

  if (
    (config.action === "read-channel" || config.action === "read-chat") &&
    !wholeNumberInRange(config.limit, 1, 50)
  ) {
    at("error", "Read between 1 and 50 messages.");
  }
}

function checkDiscord(
  config: DiscordConfig,
  at: Report,
): void {
  checkTextOrFile(config, at);
  secretName("webhook", config.webhookSecret, at);
}

function checkSlack(
  config: SlackConfig,
  at: Report,
): void {
  required(config.text, "Enter the message.", at);
  secretName("webhook", config.webhookSecret, at);
}

function checkWhatsApp(
  config: WhatsAppConfig,
  at: Report,
): void {
  secretName("access token", config.tokenSecret, at);

  if (!/^\d+$/.test(config.phoneNumberId.trim())) {
    at("error", "Enter the phone number id: a number from the app's WhatsApp › API setup page.");
  }

  const to = config.to.trim();
  if (!to) {
    at("error", "Enter the recipient's number.");
  } else if (!templated(to) && !whatsappRecipient(to)) {
    at("error", "Give the recipient's number with its country code, such as +44 7700 900123.");
  }

  if (config.mode === "template") {
    required(config.template, "Enter the approved template's name.", at);
    if (!TEMPLATE_LANGUAGE.test(config.language.trim())) {
      at("error", "Enter the template's language code, such as en_US.");
    }

    checkAttachment(config.file, at);
    if (filled(config.file) && filled(config.headerText)) {
      at("error", "A template's header is a file or a text, not both.");
    }

    const wrong = config.buttons.split("\n").find((line) => filled(line) && !TEMPLATE_BUTTON.test(line.trim()));
    if (wrong !== undefined && !templated(wrong)) {
      at("error", `Write each button as "url: <ending>" or "reply: <payload>"; "${wrong.trim()}" is neither.`);
    }

    return;
  }

  checkTextOrFile(config, at);

  const limit = filled(config.file) ? WHATSAPP_CAPTION_LIMIT : WHATSAPP_TEXT_LIMIT;
  if (tooLong(config.text, limit)) {
    at("error", `WhatsApp ${filled(config.file) ? "captions" : "messages"} can be at most ${limit} characters.`);
  }
}

function checkMessenger(
  config: MessengerConfig,
  at: Report,
): void {
  if (!config.account) {
    at("error", "Choose the Facebook account to use (connect one under Settings).");
  } else if (!config.page) {
    at("error", "Choose the Page to send from.");
  }

  if (config.action === "send") {
    const recipient = config.recipient.trim();
    if (!recipient) {
      at("error", "Enter the person's id (list the Page's conversations to find it).");
    } else if (!templated(recipient) && !/^\d+$/.test(recipient)) {
      at("error", "The person's id is a number: their id for this Page.");
    }

    checkTextOrFile(config, at);
    if (tooLong(config.text, MESSENGER_TEXT_LIMIT)) {
      at("error", `Messenger messages can be at most ${MESSENGER_TEXT_LIMIT} characters.`);
    }
  } else if (!wholeNumberInRange(config.limit, 1, 100)) {
    at("error", "List between 1 and 100 conversations.");
  }
}

function checkViber(
  config: ViberConfig,
  at: Report,
): void {
  secretName("bot token", config.tokenSecret, at);

  const receivers = viberReceivers(config.receivers);
  if (!receivers.length) {
    at("error", "Enter at least one receiver id.");
  } else if (!templated(config.receivers) && receivers.length > VIBER_BROADCAST_LIMIT) {
    at("error", `Viber broadcasts reach at most ${VIBER_BROADCAST_LIMIT} people.`);
  }

  if (!filled(config.text) && !filled(config.file)) {
    at("error", "Enter the message, or a file to send.");
  }

  if (
    filled(config.file) &&
    !templated(config.file) &&
    !isAddress(config.file)
  ) {
    at("error", "Viber fetches the file itself, so give a public https:// address.");
  }

  if (tooLong(config.text, VIBER_TEXT_LIMIT)) {
    at("error", `Viber messages can be at most ${VIBER_TEXT_LIMIT} characters.`);
  }

  const sender = config.senderName.trim();
  if (!sender || [...sender].length > VIBER_SENDER_LIMIT) {
    at("error", `Give the sender a name of 1 to ${VIBER_SENDER_LIMIT} characters.`);
  }
}

function checkTelegram(
  config: TelegramConfig,
  at: Report,
): void {
  secretName("bot token", config.tokenSecret, at);
  if (config.action === "send") {
    const chat = config.chatId.trim();
    if (!chat) {
      at("error", 'Enter the chat\'s id (run the node with "Read recent messages" to find it).');
    } else if (!templated(chat) && !TELEGRAM_CHAT.test(chat)) {
      at("error", "The chat must be its id (a number) or a public channel's @name.");
    }

    checkTextOrFile(config, at);

    const limit = filled(config.file) ? TELEGRAM_CAPTION_LIMIT : TELEGRAM_TEXT_LIMIT;
    if (config.parseMode === "none" && tooLong(config.text, limit)) {
      at("error", `Telegram ${filled(config.file) ? "captions" : "messages"} can be at most ${limit} characters.`);
    }

    const reply = config.replyTo.trim();
    if (
      reply &&
      !templated(reply) &&
      !/^\d+$/.test(reply)
    ) {
      at("error", "The message to reply to must be its id.");
    }
  } else if (!wholeNumberInRange(config.limit, 1, 100)) {
    at("error", "Read between 1 and 100 messages.");
  }
}

export const messagingSpecs: SpecsOf<
  "slack" | "discord" | "teams" | "telegram" | "whatsapp" | "messenger" | "viber" | "email"
> = {
  slack: {
    templated: ["text"],
    check: checkSlack,
  },
  discord: {
    templated: ["text", "file"],
    check: checkDiscord,
  },
  teams: {
    templated: (config) =>
      config.via === "webhook"
        ? [config.text]
        : [config.text, config.file, config.channel, config.chat, config.message],
    choices: {
      via: ["webhook", "account"],
      action: ["channel", "reply", "chat", "read-channel", "read-chat", "list"],
      format: ["text", "html"],
    },
    check: checkTeams,
  },
  telegram: {
    templated: ["chatId", "text", "file", "replyTo"],
    choices: { action: ["send", "updates"], parseMode: ["none", "MarkdownV2", "HTML"] },
    check: checkTelegram,
  },
  whatsapp: {
    templated: ["to", "text", "file", "params", "headerText", "buttons"],
    choices: { mode: ["text", "template"] },
    check: checkWhatsApp,
  },
  messenger: {
    templated: ["recipient", "text", "file"],
    choices: {
      action: ["send", "conversations"],
      tag: ["none", "HUMAN_AGENT", "ACCOUNT_UPDATE", "CONFIRMED_EVENT_UPDATE", "POST_PURCHASE_UPDATE"],
    },
    check: checkMessenger,
  },
  viber: {
    templated: ["receivers", "text", "file"],
    check: checkViber,
  },
  email: {
    templated: ["to", "subject", "body", "file", "from"],
    check: checkEmail,
  },
};
