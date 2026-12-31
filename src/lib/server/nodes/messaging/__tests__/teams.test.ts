import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { TeamsConfig } from "#lib/common/types.ts";
import { runTeams } from "#lib/server/nodes/messaging/teams.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const TEAM = "fbe2bf47-16c8-47cf-b4a5-4b9b187c508b";
const CHANNEL = "19:4a95f7d8db4c4e7fae857bcebe0623e6@thread.tacv2";
const CHANNEL_LINK = `https://teams.microsoft.com/l/channel/${encodeURIComponent(CHANNEL)}/General?groupId=${TEAM}&tenantId=t1`;
const CHAT = "19:2da4c29f6d7041eca70b638b43d45437@thread.v2";
const BASE = `https://graph.microsoft.com/v1.0/teams/${TEAM}/channels/${encodeURIComponent(CHANNEL)}`;

type Filled = {
  text: string;
  channel: string;
  chat: string;
  message: string;
};

const run = async (
  patch: Partial<TeamsConfig>,
  filled: Partial<Filled> = {},
) => {
  const account = await connectAccount({
    provider: "microsoft",
    id: "guid-1",
    name: "Ada (ada@contoso.com)",
  });
  return runTeams({
    config: { ...NODE_DEFAULTS.teams.config, via: "account", account, ...patch },
    filled: { text: "Hello team", channel: CHANNEL_LINK, chat: "", message: "", ...filled },
    signal: signal(),
    policy: open,
  });
};

describe("Teams node, as a connected account", () => {
  it("posts to a channel given by its link", async () => {
    net.routes[`POST ${BASE}/messages`] = () =>
      reply(
        {
          id: "1616990032035",
          webUrl: "https://teams.microsoft.com/l/message/x",
        },
        201,
      );
    const result = await run({ format: "html" }, { text: "<b>Hi</b>" });

    expect(JSON.parse(result.text)).toEqual({
      id: "1616990032035",
      url: "https://teams.microsoft.com/l/message/x",
    });
    expect(net.calls[0].headers.authorization).toBe("Bearer account-token-1");
    expect(net.calls[0].json).toEqual({ body: { contentType: "html", content: "<b>Hi</b>" } });
  });

  it("replies to the thread a message link points at, taking the channel from the link", async () => {
    net.routes[`POST ${BASE}/messages/1616989510408/replies`] = () => reply({ id: "1616990171266" }, 201);
    const link = `https://teams.microsoft.com/l/message/${CHANNEL}/1616990171266?tenantId=t1&groupId=${TEAM}&parentMessageId=1616989510408&teamName=Eng&channelName=General`;

    await run(
      { action: "reply" },
      {
        message: link,
        channel: "",
      },
    );
    expect(net.calls).toHaveLength(1);
  });

  it("replies to a message id in the channel field's channel, and sends to a chat", async () => {
    net.routes[`POST ${BASE}/messages/42/replies`] = () => reply({ id: "43" }, 201);
    await run(
      { action: "reply" },
      {
        message: "42",
        channel: `${TEAM}/${CHANNEL}`,
      },
    );
    net.routes[`POST https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(CHAT)}/messages`] = () =>
      reply(
        {
          id: "7",
          webUrl: null,
        },
        201,
      );
    const result = await run({ action: "chat" }, { chat: `https://teams.microsoft.com/l/chat/${CHAT}/conversations` });

    expect(JSON.parse(result.text)).toEqual({ id: "7" });
  });

  it("reads a chat's newest messages as text, leaving out system events", async () => {
    net.routes[`GET https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(CHAT)}/messages`] = () =>
      reply({
        value: [
          {
            id: "2",
            messageType: "message",
            createdDateTime: "2026-12-24T10:00:00Z",
            from: { user: { displayName: "Bo" } },
            body: { contentType: "html", content: "<p>Ship it &amp; go</p>" },
          },
          { id: "1", messageType: "systemEventMessage", body: { content: "<systemEventMessage/>" } },
        ],
      });
    const result = await run(
      {
        action: "read-chat",
        limit: 5,
      },
      { chat: CHAT },
    );

    expect(JSON.parse(result.text)).toEqual([
      { id: "2", from: "Bo", text: "Ship it & go", createdAt: "2026-12-24T10:00:00Z" },
    ]);

    const params = new URL(net.calls[0].url).searchParams;

    expect(params.get("$top")).toBe("5");
    expect(params.get("$orderby")).toBe("createdDateTime desc");
  });

  it("lists teams with each channel's value for the Channel field, and chats", async () => {
    net.routes["GET https://graph.microsoft.com/v1.0/me/joinedTeams"] = () =>
      reply({ value: [{ id: TEAM, displayName: "Eng" }] });
    net.routes[`GET https://graph.microsoft.com/v1.0/teams/${TEAM}/channels`] = () =>
      reply({ value: [{ id: CHANNEL, displayName: "General" }] });
    net.routes["GET https://graph.microsoft.com/v1.0/me/chats"] = () =>
      reply({
        value: [
          { id: CHAT, topic: null, chatType: "oneOnOne", members: [{ displayName: "Ada" }, { displayName: "Bo" }] },
        ],
      });
    const result = await run({ action: "list" });

    expect(JSON.parse(result.text)).toEqual({
      teams: [{ name: "Eng", channels: [{ name: "General", channel: `${TEAM}/${CHANNEL}` }] }],
      chats: [{ chat: CHAT, name: "Ada, Bo", type: "oneOnOne" }],
    });
  });

  it("explains a refused channel read, and refuses links it can't use", async () => {
    net.routes[`GET ${BASE}/messages`] = () =>
      reply({ error: { code: "Forbidden", message: "Missing scope permissions" } }, 403);
    await expect(run({ action: "read-channel" })).rejects.toThrow("Connect with reading channel messages");
    await expect(run({}, { channel: "https://teams.microsoft.com/l/channel/General" })).rejects.toThrow(
      "Get link to channel",
    );
    await expect(run({ action: "chat" }, { chat: "Bo" })).rejects.toThrow("Paste the chat's link");
    await expect(run({ action: "reply" }, { message: "the last one" })).rejects.toThrow("Copy link");
    await expect(run({}, { text: "" })).rejects.toThrow("The message is empty");
    await expect(run({ account: "meta:1" })).rejects.toThrow("isn't a Microsoft Teams account");
  });
});
