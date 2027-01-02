import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { WhatsAppConfig } from "#lib/common/types";
import { runWhatsApp } from "#lib/server/nodes/messaging/whatsapp.ts";
import {
  fakeNetwork,
  open,
  reply,
  signal,
} from "#lib/testing/social.ts";

const net = fakeNetwork();
const SEND = "POST https://graph.facebook.com/v27.0/106540352242922/messages";

beforeAll(() => {
  process.env.SECRET_WHATSAPP_TOKEN = "wa-token";
});
afterAll(() => {
  delete process.env.SECRET_WHATSAPP_TOKEN;
});

const run = (
  patch: Partial<WhatsAppConfig>,
  filled: Partial<{
    to: string;
    text: string;
    params: string;
  }> = {},
) =>
  runWhatsApp({
    config: { ...NODE_DEFAULTS.whatsapp.config, phoneNumberId: "106540352242922", ...patch },
    filled: { to: "+44 7700 900123", text: "Hello", params: "", headerText: "", buttons: "", ...filled },
    signal: signal(),
    policy: open,
  });

const accepted = () =>
  reply({
    messaging_product: "whatsapp",
    contacts: [{ input: "447700900123", wa_id: "447700900123" }],
    messages: [{ id: "wamid.1" }],
  });

describe("WhatsApp node", () => {
  it("writes to a person whose number is hidden by their id", async () => {
    net.routes[SEND] = accepted;
    await run({}, { to: "US.13491208655302741918" });
    expect(net.calls[0].json).toMatchObject({ recipient: "US.13491208655302741918" });
    expect(net.calls[0].json).not.toHaveProperty("to");
  });

  it("sends text to the number in the form the API wants, with link previews for links", async () => {
    net.routes[SEND] = accepted;
    const result = await run({}, { text: "See https://example.com" });

    expect(JSON.parse(result.text)).toEqual({
      messageId: "wamid.1",
      to: "447700900123",
    });
    expect(net.calls[0].headers.authorization).toBe("Bearer wa-token");
    expect(net.calls[0].json).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "447700900123",
      type: "text",
      text: { body: "See https://example.com", preview_url: true },
    });
  });

  it("sends a template with its body values in order, leaving out trailing empty lines", async () => {
    net.routes[SEND] = accepted;
    await run(
      {
        mode: "template",
        template: "order_update",
        language: "en_GB",
      },
      { params: "Ada\n#1234\n\n" },
    );
    expect(net.calls[0].json).toMatchObject({
      type: "template",
      template: {
        name: "order_update",
        language: { code: "en_GB" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "Ada" },
              { type: "text", text: "#1234" },
            ],
          },
        ],
      },
    });
  });

  it("sends a template without values as just its name", async () => {
    net.routes[SEND] = accepted;
    await run({
      mode: "template",
      template: "hello_world",
    });
    expect((net.calls[0].json as { template: unknown }).template).toEqual({
      name: "hello_world",
      language: { code: "en_US" },
    });
  });

  it("explains the 24-hour window and template errors", async () => {
    net.routes[SEND] = () =>
      reply(
        {
          error: {
            message: "(#131047) Re-engagement message",
            code: 131047,
            error_data: { details: "Message failed to send because more than 24 hours have passed" },
          },
        },
        400,
      );

    await expect(run({})).rejects.toThrow(/more than 24 hours have passed .*choose Template/);
    net.routes[SEND] = () => reply({ error: { message: "(#132001) Template name does not exist", code: 132001 } }, 404);
    await expect(
      run({
        mode: "template",
        template: "nope",
      }),
    ).rejects.toThrow("No approved template has that name");
  });

  it("refuses a bad number, a missing phone number id or template, and an empty message", async () => {
    await expect(run({}, { to: "07700" })).rejects.toThrow("with its country code");
    await expect(run({ phoneNumberId: "" })).rejects.toThrow("Enter the phone number id");
    await expect(run({ mode: "template" })).rejects.toThrow("Enter the template's name");
    await expect(run({}, { text: " " })).rejects.toThrow("The message is empty");
    expect(net.calls).toEqual([]);
  });
});
