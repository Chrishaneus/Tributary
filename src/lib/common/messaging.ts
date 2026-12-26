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
