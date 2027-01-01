import type { TeamsChannel, TeamsMessage } from "#lib/common/types";
import { TEAMS_ID, TEAMS_THREAD, WHATSAPP_USER_ID } from "#lib/common/constants";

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

/**
 * Who a WhatsApp message goes to, as the Cloud API wants it: a phone number, or the id of a person whose
 * number is hidden, such as US.13491208655302741918. Undefined when it's neither.
 */
export function whatsappRecipient(raw: string): { to: string } | { recipient: string } | undefined {
  const id = raw.trim();
  if (WHATSAPP_USER_ID.test(id)) {
    return { recipient: id };
  }

  const to = whatsappNumber(id);

  return to ? { to } : undefined;
}

/** The receiver ids in a list written one per line (or separated by commas). */
export const viberReceivers = (raw: string): string[] =>
  raw
    .split(/[\n,]/)
    .map((recipient) => recipient.trim())
    .filter(Boolean);

/** The parts of a link Teams copies ("Copy link"), such as /l/channel/<id>/<name>?groupId=<team>. */
type TeamsLink = {
  kind: string;
  id: string;
  rest: string[];
  params: URLSearchParams;
};

function teamsLink(raw: string): TeamsLink | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }

  const match = /^\/l\/(channel|chat|message)\/([^/]+)\/?(.*)$/.exec(url.pathname);
  if (!match) {
    return null;
  }

  const [, kind, id, rest] = match;

  return { kind, id: decodeURIComponent(id), rest: rest.split("/"), params: url.searchParams };
}

/** A Teams channel from its link ("Get link to channel"), a message's link in it, or "<team id>/<channel id>". */
export function teamsChannel(raw: string): TeamsChannel | null {
  const link = teamsLink(raw);
  if (link) {
    const teamId = link.params.get("groupId") ?? "";
    return (link.kind === "channel" || link.kind === "message") && TEAMS_ID.test(teamId) && TEAMS_THREAD.test(link.id)
      ? { teamId, channelId: link.id }
      : null;
  }

  const [teamId, channelId, ...more] = raw.trim().split("/");

  return !more.length && TEAMS_ID.test(teamId ?? "") && TEAMS_THREAD.test(channelId ?? "")
    ? { teamId, channelId }
    : null;
}

/** A Teams chat's id, from its link or as the id itself (19:…@thread.v2). */
export function teamsChat(raw: string): string | null {
  const link = teamsLink(raw);
  if (link) {
    return link.kind === "chat" && TEAMS_THREAD.test(link.id) ? link.id : null;
  }

  return TEAMS_THREAD.test(raw.trim()) ? raw.trim() : null;
}

/**
 * The channel message to reply to: from its link ("Copy link"), which also names the channel, or its id.
 * A link to a reply points at the thread's first message, since replies can't have replies.
 */
export function teamsMessage(raw: string): TeamsMessage | null {
  const link = teamsLink(raw);
  if (link) {
    if (link.kind !== "message") {
      return null;
    }

    const messageId = link.params.get("parentMessageId") || link.rest[0];
    const channel = teamsChannel(raw);

    return /^\d+$/.test(messageId ?? "") && channel ? { messageId, channel } : null;
  }

  return /^\d+$/.test(raw.trim()) ? { messageId: raw.trim() } : null;
}
