// Limits and formats of the messaging services, shared by the node checks and the nodes.

/** Telegram refuses longer messages (counted after formatting is parsed). */
export const TELEGRAM_TEXT_LIMIT = 4096;

/** A Telegram chat id is a number (negative for groups and channels), or a public channel's @username. */
export const TELEGRAM_CHAT = /^(-?\d+|@[A-Za-z][A-Za-z0-9_]{3,})$/;

/** WhatsApp refuses longer text messages. */
export const WHATSAPP_TEXT_LIMIT = 4096;

/**
 * A WhatsApp recipient as the Cloud API wants it: digits only, country code first. Spaces, dashes,
 * brackets and a leading + or 00 are dropped. Empty when it isn't a phone number.
 */
export function whatsappNumber(raw: string): string {
  const digits = raw
    .trim()
    .replace(/[\s().-]/g, "")
    .replace(/^(\+|00)/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : "";
}

/** Viber's limits: message text, sender name, and receivers of one broadcast. */
export const VIBER_TEXT_LIMIT = 7000;
export const VIBER_SENDER_LIMIT = 28;
export const VIBER_BROADCAST_LIMIT = 300;

/** The receiver ids in a list written one per line (or separated by commas). */
export const viberReceivers = (raw: string): string[] =>
  raw
    .split(/[\n,]/)
    .map((r) => r.trim())
    .filter(Boolean);

/** Messenger refuses longer text messages. */
export const MESSENGER_TEXT_LIMIT = 2000;
