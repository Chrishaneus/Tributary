// Teams through Microsoft Graph, as a connected Microsoft account: post to a channel, reply in a thread,
// send to a chat, read messages, or list the teams, channels and chats the account can use. Checked
// against the Microsoft Graph documentation in December 2026.
import type { TextResult } from "#lib/server/engine/types.ts";
import { AccountCallError, accountCall, type StoredAccount } from "#lib/server/accounts";
import { accountFor } from "#lib/server/nodes/social";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import type { NetworkPolicy } from "#lib/server/security";
import { teamsChannel, teamsChat, teamsMessage } from "#lib/common/messaging.ts";
import { attachmentMeta, checkAttachmentSize } from "#lib/server/nodes/attachment.ts";
import type { Attachment } from "#lib/server/nodes/types.ts";
import type { TeamsConfig } from "#lib/common/types";

const GRAPH = "https://graph.microsoft.com/v1.0";
/** Graph returns at most 50 messages a page. */
export const TEAMS_READ_LIMIT = 50;

type Call = (
  url: string,
  init: Parameters<typeof accountCall>[0]["init"],
  what: string,
) => Promise<Record<string, unknown>>;

/** Adds what a refusal usually means for Teams. */
function explain(
  error: unknown,
  action: TeamsConfig["action"],
): never {
  if (!(error instanceof AccountCallError)) {
    throw error;
  }

  let hint = "";
  if (error.status === 403 && action === "read-channel") {
    hint =
      ' Reading channel messages needs an administrator\'s consent: reconnect with "Connect with reading channel messages" under Settings.';
  } else if (error.status === 403) {
    hint = " The account may not be a member there, or the app lacks a permission; try reconnecting it under Settings.";
  } else if (error.status === 404) {
    hint = " Check the link: the team, channel, chat or message wasn't found, or the account isn't in it.";
  }

  throw new AccountCallError(`${error.message}${hint}`, error.status, error.data);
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

const readable = (message: GraphMessage) => ({
  id: message.id,
  from: message.from?.user?.displayName ?? message.from?.application?.displayName,
  text: message.body?.contentType === "html" ? htmlToText(message.body.content ?? "") : (message.body?.content ?? ""),
  createdAt: message.createdDateTime,
  ...(message.webUrl ? { url: message.webUrl } : {}),
});

/** One Teams node's run as a connected account. */
interface TeamsRun {
  config: TeamsConfig;
  filled: {
    text: string;
    channel: string;
    chat: string;
    message: string;
  };
  account: StoredAccount;
  call: Call;
  file?: Attachment;
}

/** A team or a channel, as Graph lists them. */
interface Named {
  id: string;
  displayName: string;
}

async function withItsChannels(
  team: Named,
  call: Call,
) {
  const channels = ((
    await call(
      `${GRAPH}/teams/${team.id}/channels?$select=id,displayName`,
      {},
      `Listing ${team.displayName}'s channels`,
    )
  ).value ?? []) as Named[];
  // "<team>/<channel>" is what the node's Channel field takes.
  return {
    name: team.displayName,
    channels: channels.map((channel) => ({ name: channel.displayName, channel: `${team.id}/${channel.id}` })),
  };
}

/** Lists the teams, channels and chats the account can use. */
async function listPlaces({
  account,
  call,
}: TeamsRun): Promise<TextResult> {
  const teams = ((await call(`${GRAPH}/me/joinedTeams?$select=id,displayName`, {}, "Listing teams")).value ??
    []) as Named[];
  const withChannels = await Promise.all(teams.map((team) => withItsChannels(team, call)));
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
    chats: chats.map((chat) => ({
      chat: chat.id,
      name:
        chat.topic ||
        (chat.members ?? [])
          .map((member) => member.displayName)
          .filter(Boolean)
          .join(", "),
      type: chat.chatType,
    })),
  };

  return {
    text: JSON.stringify(result, null, 2),
    meta: { account: account.name, teams: teams.length, chats: chats.length },
  };
}

/** The address of the channel a link or "<team>/<channel>" names. */
function channelUrl(raw: string): string {
  const channel = teamsChannel(raw);
  if (!channel) {
    throw new Error("Paste the channel's link (its ⋯ menu › Get link to channel).");
  }

  return `${GRAPH}/teams/${channel.teamId}/channels/${encodeURIComponent(channel.channelId)}`;
}

function chatUrl(raw: string): string {
  const chat = teamsChat(raw);
  if (!chat) {
    throw new Error("Paste the chat's link, or its id (19:…@thread.v2); list the account's chats to find it.");
  }

  return `${GRAPH}/chats/${encodeURIComponent(chat)}`;
}

async function readMessages({
  config,
  filled,
  account,
  call,
}: TeamsRun): Promise<TextResult> {
  const base = config.action === "read-channel" ? channelUrl(filled.channel) : chatUrl(filled.chat);
  const query =
    config.action === "read-chat" ? `?$top=${config.limit}&$orderby=createdDateTime desc` : `?$top=${config.limit}`;
  const data = await call(`${base}/messages${query}`, {}, "Reading messages");
  // Leave out system events, such as someone joining.
  const messages = ((data.value ?? []) as GraphMessage[])
    .filter((message) => !message.messageType || message.messageType === "message")
    .map(readable);

  return { text: JSON.stringify(messages, null, 2), meta: { account: account.name, messages: messages.length } };
}

/** Where a message goes: a chat, a channel, or the thread of the message it replies to. */
function sendUrl({
  config,
  filled,
}: TeamsRun): string {
  if (config.action === "chat") {
    return `${chatUrl(filled.chat)}/messages`;
  }

  if (config.action === "channel") {
    return `${channelUrl(filled.channel)}/messages`;
  }

  const target = teamsMessage(filled.message);
  if (!target) {
    throw new Error("Paste the link of the message to reply to (its ⋯ menu › Copy link), or its id.");
  }

  const channel = target.channel ? `${target.channel.teamId}/${target.channel.channelId}` : filled.channel;

  return `${channelUrl(channel)}/messages/${target.messageId}/replies`;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A message with an image under its text. Graph takes images inside the message, and no other files. */
function withImage(
  text: string,
  format: TeamsConfig["format"],
  file: Attachment,
) {
  if (file.kind !== "image") {
    throw new Error(`Teams messages can only hold images; "${file.name}" isn't one.`);
  }

  checkAttachmentSize(file, "Teams", 4);
  const html = format === "html" ? text : escapeHtml(text).replace(/\n/g, "<br>");

  return {
    body: {
      contentType: "html",
      content: `${html ? `<div>${html}</div>` : ""}<img src="../hostedContents/1/$value" alt="${escapeHtml(file.name)}">`,
    },
    hostedContents: [
      {
        "@microsoft.graph.temporaryId": "1",
        contentBytes: file.bytes.toString("base64"),
        contentType: file.type,
      },
    ],
  };
}

async function sendMessage(run: TeamsRun): Promise<TextResult> {
  const { filled, file, account, call, config } = run;
  const content = filled.text.trim();
  if (!content && !file) {
    throw new Error("The message is empty.");
  }

  const sent = (await call(
    sendUrl(run),
    {
      method: "POST",
      json: file ? withImage(content, config.format, file) : { body: { contentType: config.format, content } },
    },
    config.action === "reply" ? "Replying" : "Sending the message",
  )) as unknown as GraphMessage;

  return {
    text: JSON.stringify(
      {
        id: sent.id,
        ...(sent.webUrl ? { url: sent.webUrl } : {}),
      },
      null,
      2,
    ),
    meta: { account: account.name, id: sent.id, ...attachmentMeta(file) },
  };
}

/** Runs a Teams node that uses a connected account. */
export async function runTeams({
  config,
  filled,
  file,
  signal,
  policy,
}: {
  config: TeamsConfig;
  filled: {
    text: string;
    channel: string;
    chat: string;
    message: string;
  };
  file?: Attachment;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const { account, token } = await accountFor({
    key: config.account,
    provider: "microsoft",
    policy,
    signal,
  });
  const call: Call = (
    url,
    init,
    what,
  ) =>
    accountCall({
      token,
      url,
      init,
      policy,
      signal,
      what,
    }).then(
      (reply) => reply.data,
      (error) => explain(error, config.action),
    );

  const run: TeamsRun = { config, filled, file, account, call };
  switch (config.action) {
    case "list":
      return listPlaces(run);
    case "read-channel":
    case "read-chat":
      return readMessages(run);
    case "channel":
    case "reply":
    case "chat":
      return sendMessage(run);
  }
}
