// Teams through Microsoft Graph, as a connected Microsoft account: post to a channel, reply in a thread,
// send to a chat, read messages, or list the teams, channels and chats the account can use. Checked
// against the Microsoft Graph documentation in December 2026.
import type { TextResult } from "#lib/server/engine/types.ts";
import { AccountCallError, accountCall } from "#lib/server/accounts/connect.ts";
import { accountFor } from "#lib/server/nodes/social/account.ts";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import type { NetPolicy } from "#lib/server/security/network-guard.ts";
import { teamsChannel, teamsChat, teamsMessage } from "#lib/common/messaging.ts";
import type { TeamsConfig } from "#lib/common/types.ts";

const GRAPH = "https://graph.microsoft.com/v1.0";
/** Graph returns at most 50 messages a page. */
export const TEAMS_READ_LIMIT = 50;

type Call = (url: string, init: Parameters<typeof accountCall>[2], what: string) => Promise<Record<string, unknown>>;

/** Adds what a refusal usually means for Teams. */
function explain(err: unknown, action: TeamsConfig["action"]): never {
  if (!(err instanceof AccountCallError)) throw err;
  let hint = "";
  if (err.status === 403 && action === "read-channel") {
    hint =
      ' Reading channel messages needs an administrator\'s consent: reconnect with "Connect with reading channel messages" under Settings.';
  } else if (err.status === 403) {
    hint = " The account may not be a member there, or the app lacks a permission; try reconnecting it under Settings.";
  } else if (err.status === 404) {
    hint = " Check the link: the team, channel, chat or message wasn't found, or the account isn't in it.";
  }
  throw new AccountCallError(`${err.message}${hint}`, err.status, err.data);
}

interface GraphMessage {
  id: string;
  createdDateTime?: string;
  webUrl?: string | null;
  messageType?: string;
  from?: {
    user?: { displayName?: string };
    application?: { displayName?: string };
  } | null;
  body?: {
    contentType?: string;
    content?: string;
  };
}

const readable = (m: GraphMessage) => ({
  id: m.id,
  from: m.from?.user?.displayName ?? m.from?.application?.displayName,
  text: m.body?.contentType === "html" ? htmlToText(m.body.content ?? "") : (m.body?.content ?? ""),
  createdAt: m.createdDateTime,
  ...(m.webUrl ? { url: m.webUrl } : {}),
});

/** Runs a Teams node that uses a connected account. */
export async function runTeams(
  c: TeamsConfig,
  filled: {
    text: string;
    channel: string;
    chat: string;
    message: string;
  },
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<TextResult> {
  const { account, token } = await accountFor(c.account, "microsoft", policy, signal);
  const call: Call = (url, init, what) =>
    accountCall(token, url, init, policy, signal, what).then(
      (r) => r.data,
      (err) => explain(err, c.action),
    );

  if (c.action === "list") {
    const teams = ((await call(`${GRAPH}/me/joinedTeams?$select=id,displayName`, {}, "Listing teams")).value ?? []) as {
      id: string;
      displayName: string;
    }[];
    const withChannels = await Promise.all(
      teams.map(async (t) => {
        const channels = ((
          await call(
            `${GRAPH}/teams/${t.id}/channels?$select=id,displayName`,
            {},
            `Listing ${t.displayName}'s channels`,
          )
        ).value ?? []) as {
          id: string;
          displayName: string;
        }[];
        // "<team>/<channel>" is what the node's Channel field takes.
        return {
          name: t.displayName,
          channels: channels.map((character) => ({ name: character.displayName, channel: `${t.id}/${character.id}` })),
        };
      }),
    );
    const chats = ((
      await call(`${GRAPH}/me/chats?$top=50&$expand=members&$select=id,topic,chatType`, {}, "Listing chats")
    ).value ?? []) as {
      id: string;
      topic?: string | null;
      chatType: string;
      members?: { displayName?: string }[];
    }[];
    const result = {
      teams: withChannels,
      chats: chats.map((character) => ({
        chat: character.id,
        name:
          character.topic ||
          (character.members ?? [])
            .map((m) => m.displayName)
            .filter(Boolean)
            .join(", "),
        type: character.chatType,
      })),
    };
    return {
      text: JSON.stringify(result, null, 2),
      meta: { account: account.name, teams: teams.length, chats: chats.length },
    };
  }

  const needChannel = (raw: string) => {
    const channel = teamsChannel(raw);
    if (!channel) throw new Error("Paste the channel's link (its ⋯ menu › Get link to channel).");
    return `${GRAPH}/teams/${channel.teamId}/channels/${encodeURIComponent(channel.channelId)}`;
  };
  const needChat = (raw: string) => {
    const chat = teamsChat(raw);
    if (!chat) {
      throw new Error("Paste the chat's link, or its id (19:…@thread.v2); list the account's chats to find it.");
    }
    return `${GRAPH}/chats/${encodeURIComponent(chat)}`;
  };

  if (c.action === "read-channel" || c.action === "read-chat") {
    const base = c.action === "read-channel" ? needChannel(filled.channel) : needChat(filled.chat);
    const query = c.action === "read-chat" ? `?$top=${c.limit}&$orderby=createdDateTime desc` : `?$top=${c.limit}`;
    const data = await call(`${base}/messages${query}`, {}, "Reading messages");
    // Leave out system events, such as someone joining.
    const messages = ((data.value ?? []) as GraphMessage[])
      .filter((m) => !m.messageType || m.messageType === "message")
      .map(readable);
    return { text: JSON.stringify(messages, null, 2), meta: { account: account.name, messages: messages.length } };
  }

  const content = filled.text.trim();
  if (!content) throw new Error("The message is empty.");
  let url: string;
  if (c.action === "chat") {
    url = `${needChat(filled.chat)}/messages`;
  } else if (c.action === "reply") {
    const target = teamsMessage(filled.message);
    if (!target) throw new Error("Paste the link of the message to reply to (its ⋯ menu › Copy link), or its id.");
    url = `${needChannel(target.channel ? `${target.channel.teamId}/${target.channel.channelId}` : filled.channel)}/messages/${target.messageId}/replies`;
  } else {
    url = `${needChannel(filled.channel)}/messages`;
  }
  const sent = (await call(
    url,
    { method: "POST", json: { body: { contentType: c.format, content } } },
    c.action === "reply" ? "Replying" : "Sending the message",
  )) as unknown as GraphMessage;
  return {
    text: JSON.stringify({ id: sent.id, ...(sent.webUrl ? { url: sent.webUrl } : {}) }, null, 2),
    meta: { account: account.name, id: sent.id },
  };
}
