import { NODE_DEFAULTS } from "#lib/common/constants";
import type { ViberConfig } from "#lib/common/types";
import { runViber } from "#lib/server/nodes/messaging/viber.ts";
import {
  fakeNetwork,
  open,
  reply,
  signal,
} from "#lib/testing/social.ts";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

const net = fakeNetwork();

beforeAll(() => {
  process.env.SECRET_VIBER_TOKEN = "viber-token";
});
afterAll(() => {
  delete process.env.SECRET_VIBER_TOKEN;
});

const run = (
  patch: Partial<ViberConfig>,
  filled: Partial<{
    receivers: string;
    text: string;
  }> = {},
) =>
  runViber({
    config: { ...NODE_DEFAULTS.viber.config, ...patch },
    filled: { receivers: "01234567890A=", text: "Hello", fileUrl: "", ...filled },
    signal: signal(),
    policy: open,
  });

describe("Viber node", () => {
  it("sends to one subscriber with the bot's token and sender name", async () => {
    net.routes["POST https://chatapi.viber.com/pa/send_message"] = () =>
      reply({
        status: 0,
        status_message: "ok",
        message_token: 5741311803571721000,
      });
    const result = await run({ senderName: "Acme" });

    expect(JSON.parse(result.text)).toMatchObject({
      sent: 1,
      failed: [],
    });
    expect(net.calls[0].headers["x-viber-auth-token"]).toBe("viber-token");
    expect(net.calls[0].json).toEqual({
      receiver: "01234567890A=",
      type: "text",
      text: "Hello",
      sender: { name: "Acme" },
    });
  });

  it("broadcasts to several, and lists who it couldn't reach", async () => {
    net.routes["POST https://chatapi.viber.com/pa/broadcast_message"] = () =>
      reply({
        status: 0,
        status_message: "ok",
        message_token: 40808912438712,
        failed_list: [{ receiver: "b", status: 6, status_message: "Not subscribed" }],
      });
    const result = await run({}, { receivers: "a\nb, c" });

    expect(JSON.parse(result.text)).toEqual({
      messageToken: "40808912438712",
      sent: 2,
      failed: [
        {
          receiver: "b",
          reason: "Not subscribed (status 6). That person isn't subscribed to the bot: they must message it first.",
        },
      ],
    });

    expect((net.calls[0].json as { broadcast_list: string[] }).broadcast_list).toEqual(["a", "b", "c"]);
  });

  it("fails when Viber refuses with a 200, or nobody could be reached", async () => {
    net.routes["POST https://chatapi.viber.com/pa/send_message"] = () =>
      reply({
        status: 6,
        status_message: "notSubscribed",
      });
    await expect(run({})).rejects.toThrow("isn't subscribed to the bot");
    net.routes["POST https://chatapi.viber.com/pa/broadcast_message"] = () =>
      reply({
        status: 0,
        status_message: "ok",
        failed_list: [
          { receiver: "a", status: 5, status_message: "Not found" },
          { receiver: "b", status: 5, status_message: "Not found" },
        ],
      });

    await expect(run({}, { receivers: "a\nb" })).rejects.toThrow("couldn't deliver to anyone");
  });

  it("refuses no receivers, too many, an empty message and a bad sender name", async () => {
    await expect(run({}, { receivers: " \n " })).rejects.toThrow("at least one receiver");
    await expect(run({}, { receivers: Array.from({ length: 301 }, (_, i) => `r${i}`).join("\n") })).rejects.toThrow(
      "at most 300",
    );
    await expect(run({}, { text: "" })).rejects.toThrow("The message is empty");
    await expect(run({ senderName: "x".repeat(29) })).rejects.toThrow("1 to 28 characters");
    expect(net.calls).toEqual([]);
  });
});
