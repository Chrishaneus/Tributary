import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { TelegramConfig } from "#lib/common/types";
import { runTelegram } from "#lib/server/nodes/messaging/telegram.ts";
import {
  fakeNetwork,
  open,
  reply,
  signal,
} from "#lib/testing/social.ts";

const net = fakeNetwork();
const API = "https://api.telegram.org/bot123:secret-token";

beforeAll(() => {
  process.env.SECRET_TELEGRAM_BOT_TOKEN = "123:secret-token";
});
afterAll(() => {
  delete process.env.SECRET_TELEGRAM_BOT_TOKEN;
});

const run = (
  patch: Partial<TelegramConfig>,
  filled: Partial<{
    chatId: string;
    text: string;
    replyTo: string;
  }> = {},
) =>
  runTelegram({
    config: { ...NODE_DEFAULTS.telegram.config, ...patch },
    filled: { chatId: "-1001", text: "Hello", replyTo: "", ...filled },
    signal: signal(),
    policy: open,
  });

describe("Telegram node", () => {
  it("sends a message with the chosen formatting, silently, as a reply", async () => {
    net.routes[`POST ${API}/sendMessage`] = () =>
      reply({
        ok: true,
        result: { message_id: 42, chat: { id: -1001, type: "supergroup", title: "Team" } },
      });
    const result = await run(
      {
        parseMode: "HTML",
        silent: true,
      },
      {
        text: "<b>Hi</b>",
        replyTo: "7",
      },
    );

    expect(JSON.parse(result.text)).toEqual({
      messageId: 42,
      chatId: -1001,
      chat: "Team",
    });
    expect(net.calls[0].json).toEqual({
      chat_id: -1001,
      text: "<b>Hi</b>",
      parse_mode: "HTML",
      disable_notification: true,
      reply_parameters: { message_id: 7, allow_sending_without_reply: true },
    });
  });

  it("sends to a public channel by its @name, as plain text", async () => {
    net.routes[`POST ${API}/sendMessage`] = () =>
      reply({
        ok: true,
        result: { message_id: 1, chat: { id: -100, type: "channel", username: "acme_news" } },
      });
    const result = await run({}, { chatId: "@acme_news" });

    expect(JSON.parse(result.text).chat).toBe("@acme_news");
    expect(net.calls[0].json).toEqual({
      chat_id: "@acme_news",
      text: "Hello",
    });
  });

  it("reads recent messages with each chat's id, without marking them read", async () => {
    net.routes[`POST ${API}/getUpdates`] = () =>
      reply({
        ok: true,
        result: [
          {
            update_id: 1,
            message: {
              message_id: 5,
              chat: { id: 99, type: "private", first_name: "Ada", last_name: "L" },
              from: { id: 99, first_name: "Ada", last_name: "L" },
              text: "hi bot",
              date: 1798000000,
            },
          },
          { update_id: 2, edited_message: { message_id: 5 } },
        ],
      });
    const result = await run({
      action: "updates",
      limit: 10,
    });

    expect(JSON.parse(result.text)).toEqual([
      {
        chatId: 99,
        chat: "Ada L",
        chatType: "private",
        from: "Ada L",
        messageId: 5,
        text: "hi bot",
        date: new Date(1798000000 * 1000).toISOString(),
      },
    ]);

    expect(net.calls[0].json).toEqual({
      limit: 10,
      allowed_updates: ["message", "channel_post"],
    });
  });

  it("explains Telegram's refusals", async () => {
    net.routes[`POST ${API}/sendMessage`] = () =>
      reply(
        {
          ok: false,
          error_code: 400,
          description: "Bad Request: chat not found",
        },
        400,
      );
    await expect(run({})).rejects.toThrow(/chat not found\. Check the chat id/);
    net.routes[`POST ${API}/sendMessage`] = () =>
      reply(
        {
          ok: false,
          error_code: 429,
          description: "Too Many Requests",
          parameters: { retry_after: 12 },
        },
        429,
      );
    await expect(run({})).rejects.toThrow("Telegram asks to wait 12 seconds");
    net.routes[`POST ${API}/sendMessage`] = () =>
      reply(
        {
          ok: false,
          error_code: 401,
          description: "Unauthorized",
        },
        401,
      );
    await expect(run({})).rejects.toThrow("Check the bot token");
  });

  it("refuses a bad chat, an empty or too long message, and a missing secret", async () => {
    await expect(run({}, { chatId: "team chat" })).rejects.toThrow("Give the chat as its id");
    await expect(run({}, { text: "  " })).rejects.toThrow("The message is empty");
    await expect(run({}, { text: "x".repeat(4097) })).rejects.toThrow("at most 4096 characters");
    await expect(run({}, { replyTo: "abc" })).rejects.toThrow("must be its id");
    await expect(run({ tokenSecret: "NOPE" })).rejects.toThrow("The secret NOPE isn't set");
    expect(net.calls).toEqual([]);
  });
});
