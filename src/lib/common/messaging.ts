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
    .map((recipient) => recipient.trim())
    .filter(Boolean);

/** Messenger refuses longer text messages. */
export const MESSENGER_TEXT_LIMIT = 2000;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Teams thread ids: channels end in @thread.tacv2 (or the older @thread.skype), chats in @thread.v2 and others. */
const THREAD = /^19:[^\s/?#]+@[^\s/?#]+$/;

/** The parts of a link Teams copies ("Copy link"), such as /l/channel/<id>/<name>?groupId=<team>. */
type TeamsLink = {
  kind: string;
  id: string;
  rest: string[];
  params: URLSearchParams;
};

export type TeamsChannel = {
  teamId: string;
  channelId: string;
};

export type TeamsMessage = {
  messageId: string;
  /** Known when the message was given as a link. */
  channel?: TeamsChannel;
};

function teamsLink(raw: string): TeamsLink | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }

  const match = /^\/l\/(channel|chat|message)\/([^/]+)\/?(.*)$/.exec(url.pathname);
  if (!match) return null;

  const [, kind, id, rest] = match;
  return { kind, id: decodeURIComponent(id), rest: rest.split("/"), params: url.searchParams };
}

/** A Teams channel from its link ("Get link to channel"), a message's link in it, or "<team id>/<channel id>". */
export function teamsChannel(raw: string): TeamsChannel | null {
  const link = teamsLink(raw);
  if (link) {
    const teamId = link.params.get("groupId") ?? "";
    return (link.kind === "channel" || link.kind === "message") && GUID.test(teamId) && THREAD.test(link.id)
      ? { teamId, channelId: link.id }
      : null;
  }

  const [teamId, channelId, ...more] = raw.trim().split("/");
  return !more.length && GUID.test(teamId ?? "") && THREAD.test(channelId ?? "") ? { teamId, channelId } : null;
}

/** A Teams chat's id, from its link or as the id itself (19:…@thread.v2). */
export function teamsChat(raw: string): string | null {
  const link = teamsLink(raw);
  if (link) return link.kind === "chat" && THREAD.test(link.id) ? link.id : null;
  return THREAD.test(raw.trim()) ? raw.trim() : null;
}

/**
 * The channel message to reply to: from its link ("Copy link"), which also names the channel, or its id.
 * A link to a reply points at the thread's first message, since replies can't have replies.
 */
export function teamsMessage(raw: string): TeamsMessage | null {
  const link = teamsLink(raw);
  if (link) {
    if (link.kind !== "message") return null;
    const messageId = link.params.get("parentMessageId") || link.rest[0];
    const channel = teamsChannel(raw);
    return /^\d+$/.test(messageId ?? "") && channel ? { messageId, channel } : null;
  }

  return /^\d+$/.test(raw.trim()) ? { messageId: raw.trim() } : null;
}
