// Limits and formats of the messaging services, shared by the node checks and the nodes.

/** Telegram refuses longer messages (counted after formatting is parsed). */
export const TELEGRAM_TEXT_LIMIT = 4096;

/** A Telegram chat id is a number (negative for groups and channels), or a public channel's @username. */
export const TELEGRAM_CHAT = /^(-?\d+|@[A-Za-z][A-Za-z0-9_]{3,})$/;
