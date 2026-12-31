import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { MessengerConfig } from "#lib/common/types.ts";
import { runMessenger } from "#lib/server/nodes/messaging/messenger.ts";
import { connectAccount, fakeNetwork, open, reply, signal } from "#lib/testing/social.ts";

const net = fakeNetwork();
const PAGES = [{ id: "p1", name: "Acme", accessToken: "page-token-1" }];
const SEND = "POST https://graph.facebook.com/v27.0/p1/messages";
const run = (
  patch: Partial<MessengerConfig>,
  filled: Partial<{
    recipient: string;
    text: string;
  }> = {},
) =>
  runMessenger({
    config: { ...NODE_DEFAULTS.messenger.config, page: "p1", ...patch },
    filled: { recipient: "6543210", text: "Thanks for writing", ...filled },
    signal: signal(),
    policy: open,
  });

describe("Messenger node", () => {
  it("replies within the 24-hour window with the Page's token", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes[SEND] = () =>
      reply({
        recipient_id: "6543210",
        message_id: "m_1",
      });
    const result = await run({ account });

    expect(JSON.parse(result.text)).toEqual({
      messageId: "m_1",
      recipient: "6543210",
    });
    expect(net.calls[0].headers.authorization).toBe("Bearer page-token-1");
    expect(net.calls[0].json).toEqual({
      recipient: { id: "6543210" },
      messaging_type: "RESPONSE",
      message: { text: "Thanks for writing" },
    });
  });

  it("sends with a message tag after the window", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes[SEND] = () =>
      reply({
        recipient_id: "6543210",
        message_id: "m_2",
      });
    await run({
      account,
      tag: "HUMAN_AGENT",
    });
    expect(net.calls[0].json).toMatchObject({
      messaging_type: "MESSAGE_TAG",
      tag: "HUMAN_AGENT",
    });
  });

  it("lists conversations with the people's ids, leaving out the Page", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes["GET https://graph.facebook.com/v27.0/p1/conversations"] = () =>
      reply({
        data: [
          {
            id: "t_1",
            participants: {
              data: [
                { id: "6543210", name: "Bo" },
                { id: "p1", name: "Acme" },
              ],
            },
            snippet: "Is it open today?",
            updated_time: "2026-12-24T10:00:00+0000",
          },
        ],
      });
    const result = await run({
      account,
      action: "conversations",
      limit: 5,
    });

    expect(JSON.parse(result.text)).toEqual([
      {
        id: "t_1",
        people: [{ id: "6543210", name: "Bo" }],
        snippet: "Is it open today?",
        updatedAt: "2026-12-24T10:00:00+0000",
      },
    ]);

    const params = new URL(net.calls[0].url).searchParams;

    expect(params.get("platform")).toBe("messenger");
    expect(params.get("limit")).toBe("5");
  });

  it("explains the 24-hour window and missing permission", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    net.routes[SEND] = () =>
      reply(
        {
          error: { message: "(#10) This message is sent outside of allowed window.", code: 10, error_subcode: 2018278 },
        },
        400,
      );
    await expect(run({ account })).rejects.toThrow(/outside of allowed window.*More than 24 hours.*Human agent/);
    net.routes[SEND] = () =>
      reply({ error: { message: "(#200) Requires pages_messaging permission", code: 200 } }, 403);
    await expect(run({ account })).rejects.toThrow("Connect with Messenger");
  });

  it("refuses a bad recipient, an empty or long message", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "u1",
      name: "Ada",
      extra: { pages: PAGES },
    });

    await expect(run({ account }, { recipient: "Bo" })).rejects.toThrow("Give the person's id");
    await expect(run({ account }, { text: "" })).rejects.toThrow("The message is empty");
    await expect(run({ account }, { text: "x".repeat(2001) })).rejects.toThrow("at most 2000");
    expect(net.calls).toEqual([]);
  });
});
