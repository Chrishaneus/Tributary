import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { newMessageTrigger } from "#lib/common/messaging/message-trigger.ts";
import type { MessageTrigger, Workflow } from "#lib/common/types";
import {
  messageTriggerStatus,
  startMessageTriggers,
  stopAllMessageTriggers,
  syncMessageTrigger,
} from "#lib/server/messages/message-triggers.ts";
import { listRuns } from "#lib/server/storage/runs.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import { fakeNetwork, reply } from "#lib/testing/social.ts";
import {
  edge,
  makeWorkflow,
  node,
} from "#lib/testing/workflow-builders.ts";

const TOKEN = "123:secret-token";
const API = `https://api.telegram.org/bot${TOKEN}`;
const net = fakeNetwork();

/** Messages Telegram has for the bot, and the request waiting for more. */
let updates: { update_id: number }[] = [];
let wake = () => {};
let nextId = 100;

const message = (
  text: string,
  chat = 42,
) => ({
  update_id: nextId++,
  message: {
    message_id: 7,
    chat: { id: chat, type: "private", first_name: "Ada" },
    from: { id: chat, first_name: "Ada" },
    text,
  },
});

/** Delivers messages, as if they were just written. */
const write = (...written: { update_id: number }[]) => {
  updates.push(...written);
  wake();
};

const sent = () => net.calls.filter((call) => call.url.endsWith("/sendMessage")).map((call) => call.json!);

beforeEach(() => {
  process.env.SECRET_TELEGRAM_BOT_TOKEN = TOKEN;
  updates = [];
  net.routes[`${API}/getMe`] = () =>
    reply({
      ok: true,
      result: { id: 1, is_bot: true, username: "acme_bot" },
    });
  net.routes[`${API}/sendMessage`] = () =>
    reply({
      ok: true,
      result: { message_id: 8, chat: { id: 42 } },
    });
  net.routes[`${API}/getUpdates`] = async ({ json }) => {
    const { offset, timeout } = json as {
      offset: number;
      timeout: number;
    };
    if (offset < 0) {
      updates = updates.slice(offset);
    } else {
      updates = updates.filter((update) => update.update_id >= offset);
      if (!updates.length && timeout) {
        await new Promise<void>((resolve) => (wake = resolve));
      }
    }

    return reply({
      ok: true,
      result: updates,
    });
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  stopAllMessageTriggers();
  wake();
  delete process.env.SECRET_TELEGRAM_BOT_TOKEN;
});

const answering = (
  id: string,
  trigger: Partial<MessageTrigger> = {},
  template = "{{message.from}} ({{message.chat}}) said {{input}}",
): Workflow => ({
  ...makeWorkflow(
    [node("t", "trigger"), node("tpl", "template", { template }), node("o", "output")],
    [edge("t", "tpl"), edge("tpl", "o")],
  ),
  id,
  messages: { ...newMessageTrigger(), enabled: true, chats: "42", ...trigger },
});

/** Saves a workflow and waits until its bot listens. */
async function listen(workflow: Workflow) {
  await saveWorkflow(workflow);
  syncMessageTrigger(workflow);
  await vi.waitFor(() => expect(messageTriggerStatus(workflow.id).state).toBe("listening"));
}

describe("message triggers", () => {
  it("run the workflow for a message and answer it", async () => {
    await listen(answering("wf-answer"));
    expect(messageTriggerStatus("wf-answer")).toEqual({
      state: "listening",
      service: "telegram",
      bot: "@acme_bot",
      ignored: [],
    });
    write(message("hello"));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({
      chat_id: 42,
      text: "Ada (42) said hello",
      reply_parameters: { message_id: 7, allow_sending_without_reply: true },
    });
    expect(await listRuns("wf-answer")).toMatchObject([{ trigger: "message", ok: true }]);
  });

  it("pass over messages from before they were turned on, and a person opening the bot", async () => {
    updates = [message("old 1"), message("old 2")];
    await listen(answering("wf-new"));
    write(message("/start"), message("new"));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0].text).toContain("said new");
    expect(await listRuns("wf-new")).toHaveLength(1);
  });

  it("ignore chats that aren't listed, and say which", async () => {
    await listen(answering("wf-listed"));
    write(message("let me in", 99), message("hi"));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0].chat_id).toBe(42);
    expect(messageTriggerStatus("wf-listed").ignored).toEqual([{ chat: "99", name: "Ada" }]);
  });

  it("can take anyone's messages, and not answer", async () => {
    await listen(
      answering("wf-anyone", {
        from: "anyone",
        chats: "",
        reply: false,
      }),
    );
    write(message("hi", 99));
    await vi.waitFor(async () => expect(await listRuns("wf-anyone")).toHaveLength(1));
    expect(sent()).toEqual([]);
  });

  it("share one listener between workflows with the same bot", async () => {
    await listen(answering("wf-one", {}, "one"));
    await listen(answering("wf-two", {}, "two"));
    write(message("hi"));
    await vi.waitFor(() => expect(sent()).toHaveLength(2));
    expect(new Set(sent().map(({ text }) => text))).toEqual(new Set(["one", "two"]));
    expect(net.calls.filter((call) => call.url.endsWith("/getMe"))).toHaveLength(1);
  });

  it("don't tell the chat why a run failed", async () => {
    const failing = answering("wf-fails");

    failing.nodes[1] = node("tpl", "http", { url: "http://169.254.169.254/" });
    await listen(failing);
    write(message("hi"));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0].text).toBe("Sorry, something went wrong.");
    expect(await listRuns("wf-fails")).toMatchObject([{ ok: false }]);
  });

  it("stop a run under way when turned off, without an answer", async () => {
    const waiting = answering("wf-off");

    waiting.nodes[1] = node("tpl", "wait", { seconds: 30 });
    await listen(waiting);
    write(message("hi"));
    await vi.waitFor(() => expect(updates).toEqual([]));
    await new Promise((resolve) => setTimeout(resolve, 100));
    syncMessageTrigger({
      ...waiting,
      messages: { ...waiting.messages!, enabled: false },
    });
    await vi.waitFor(async () => expect(await listRuns("wf-off")).toMatchObject([{ ok: false }]));
    expect(messageTriggerStatus("wf-off")).toEqual({
      state: "off",
      ignored: [],
    });
    expect(sent()).toEqual([]);
  });

  it("say why the bot can't listen, without its token", async () => {
    net.routes[`${API}/getUpdates`] = () =>
      reply(
        {
          ok: false,
          error_code: 409,
          description: `Conflict: webhook is active for bot${TOKEN}`,
        },
        409,
      );
    syncMessageTrigger(answering("wf-conflict"));
    await vi.waitFor(() => expect(messageTriggerStatus("wf-conflict").state).toBe("failed"));

    const { error } = messageTriggerStatus("wf-conflict");

    expect(error).toContain("webhook is active");
    expect(error).not.toContain(TOKEN);
    delete process.env.SECRET_TELEGRAM_BOT_TOKEN;
    syncMessageTrigger(answering("wf-conflict"));
    expect(messageTriggerStatus("wf-conflict").error).toContain("SECRET_TELEGRAM_BOT_TOKEN");
  });

  it("start with the server for the saved workflows that have one", async () => {
    await saveWorkflow(answering("wf-saved"));
    await startMessageTriggers();
    expect(messageTriggerStatus("wf-saved").state).toBe("connecting");
  });
});
