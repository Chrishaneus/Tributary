// Limits and formats of the messaging services, shared by the node checks and the nodes.
import type { ChatIdFormat, MessageService } from "#lib/common/types";

/** Telegram refuses longer messages (counted after formatting is parsed). */
export const TELEGRAM_TEXT_LIMIT = 4096;

/** A Telegram chat id is a number (negative for groups and channels), or a public channel's @username. */
export const TELEGRAM_CHAT = /^(-?\d+|@[A-Za-z][A-Za-z0-9_]{3,})$/;

/** WhatsApp refuses longer text messages. */
export const WHATSAPP_TEXT_LIMIT = 4096;

/** The id WhatsApp gives a person for one business, in place of a phone number they hide behind a username. */
export const WHATSAPP_USER_ID = /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/;

/** Viber's limits: message text, sender name, and receivers of one broadcast. */
export const VIBER_TEXT_LIMIT = 7000;

export const VIBER_SENDER_LIMIT = 28;

export const VIBER_BROADCAST_LIMIT = 300;

/** Messenger refuses longer text messages. */
export const MESSENGER_TEXT_LIMIT = 2000;

export const TEAMS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Teams thread ids: channels end in @thread.tacv2 (or the older @thread.skype), chats in @thread.v2 and others. */
export const TEAMS_THREAD = /^19:[^\s/?#]+@[^\s/?#]+$/;

/** A WhatsApp template's language, such as en or en_US. */
export const TEMPLATE_LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** The node kinds that can send a test message. */
export const TEST_MESSAGE_KINDS = [
  "slack",
  "discord",
  "teams",
  "telegram",
  "whatsapp",
  "messenger",
  "viber",
  "email",
] as const;

/** What a test message says, in place of the node's own text. */
export const TEST_MESSAGE_TITLE = "Test message from Tributary";

export const TEST_MESSAGE_TEXT = `${TEST_MESSAGE_TITLE}. If you can read this, the node's settings work.`;

/** The services whose messages can start a workflow. */
export const MESSAGE_SERVICES = ["telegram", "whatsapp", "messenger", "viber"] as const;

/** The secret each service's token is usually kept in; Messenger uses a connected account instead. */
export const MESSAGE_TOKEN_SECRETS: Record<MessageService, string> = {
  telegram: "TELEGRAM_BOT_TOKEN",
  whatsapp: "WHATSAPP_TOKEN",
  messenger: "",
  viber: "VIBER_TOKEN",
};

/** What each service's ids of chats look like. */
export const MESSAGE_CHAT_IDS: Record<MessageService, ChatIdFormat> = {
  telegram: { pattern: /^-?\d+$/, hint: "which is a number such as 123456789 or -1001234567890" },
  whatsapp: {
    pattern: new RegExp(`^[1-9]\\d{6,14}$|${WHATSAPP_USER_ID.source}`),
    hint: "which is a phone number with its country code and only digits, such as 447700900123",
  },
  messenger: { pattern: /^\d+$/, hint: "which is a number the Page knows the person by" },
  viber: { pattern: /^[A-Za-z0-9+/_-]+={0,2}$/, hint: "which looks like 01234567890A=" },
};

/** Telegram's limit on the text under a photo or other file. */
export const TELEGRAM_CAPTION_LIMIT = 1024;

/** WhatsApp's limit on the text under a photo, video or document. */
export const WHATSAPP_CAPTION_LIMIT = 1024;

/** Viber's limit on the text under a picture. */
export const VIBER_CAPTION_LIMIT = 768;

/** A line that fills in one button of a WhatsApp template. */
export const TEMPLATE_BUTTON = /^(url|reply):\s*(\S.*)$/i;
