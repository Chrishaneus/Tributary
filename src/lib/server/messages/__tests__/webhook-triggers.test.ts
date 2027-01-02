import { newMessageTrigger } from "#lib/common/messaging/message-trigger.ts";
import type { MessageTrigger, Workflow } from "#lib/common/types";
import {
  messageTriggerStatus,
  stopAllMessageTriggers,
  syncMessageTrigger,
} from "#lib/server/messages/message-triggers.ts";
import { isSigned } from "#lib/server/messages/webhook-signature.ts";
import { listRuns } from "#lib/server/storage/runs.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import {
  connectAccount,
  fakeNetwork,
  reply,
} from "#lib/testing/social.ts";
import {
  edge,
  makeWorkflow,
  node,
} from "#lib/testing/workflow-builders.ts";
import { GET, POST } from "../../../../routes/api/hooks/messages/[service]/+server.ts";
import { createHmac } from "node:crypto";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const GRAPH = "https://graph.facebook.com/v27.0";
const VIBER = "https://chatapi.viber.com/pa";
const NUMBER = "106540352242922";
const PAGE = "682498302938465";
const ENVIRONMENT = {
  SECRET_META_CLIENT_ID: "app-1",
  SECRET_META_CLIENT_SECRET: "meta-app-secret",
  SECRET_WHATSAPP_TOKEN: "wa-token",
  SECRET_VIBER_TOKEN: "viber-token",
  WEBHOOK_ORIGIN: "https://hooks.example.com",
};
const net = fakeNetwork();
let messageCount = 0;

beforeEach(() => {
  Object.assign(process.env, ENVIRONMENT);
  net.routes[`GET ${GRAPH}/${NUMBER}`] = () =>
    reply({
      verified_name: "Acme",
      display_phone_number: "+1 555 078 3881",
    });
  net.routes[`POST ${GRAPH}/${NUMBER}/messages`] = () => reply({ messages: [{ id: "wamid.answer" }] });
  net.routes[`GET ${GRAPH}/${PAGE}/subscribed_apps`] = () =>
    reply({ data: [{ id: "app-1", subscribed_fields: ["feed"] }] });
  net.routes[`POST ${GRAPH}/${PAGE}/subscribed_apps`] = () => reply({ success: true });
  net.routes[`POST ${GRAPH}/${PAGE}/messages`] = () =>
    reply({
      recipient_id: "77",
      message_id: "m_answer",
    });
  net.routes[`GET ${GRAPH}/77`] = () =>
    reply({
      first_name: "Ada",
      last_name: "Lovelace",
    });
  net.routes[`POST ${VIBER}/get_account_info`] = () =>
    reply({
      status: 0,
      name: "Acme bot",
      webhook: "https://elsewhere.example.com",
    });
  net.routes[`POST ${VIBER}/set_webhook`] = () => reply({ status: 0 });
  net.routes[`POST ${VIBER}/send_message`] = () =>
    reply({
      status: 0,
      message_token: 1,
    });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  stopAllMessageTriggers();
  for (const name of Object.keys(ENVIRONMENT)) {
    delete process.env[name];
  }
});

const callsTo = (end: string) =>
  net.calls.filter(({ url, method }) => method === "POST" && url.endsWith(end)).map(({ json, form }) => json ?? form);

const workflowFor = (
  id: string,
  trigger: Partial<MessageTrigger> & Pick<MessageTrigger, "service">,
): Workflow => ({
  ...makeWorkflow(
    [
      node("t", "trigger"),
      node("tpl", "template", { template: "{{message.from}} ({{message.chat}}) said {{input}}" }),
      node("o", "output"),
    ],
    [edge("t", "tpl"), edge("tpl", "o")],
  ),
  id,
  messages: { ...newMessageTrigger(trigger.service), enabled: true, ...trigger },
});

/** Saves a workflow and waits until it's connected to its service. */
async function connect(workflow: Workflow) {
  await saveWorkflow(workflow);
  syncMessageTrigger(workflow);
  await vi.waitFor(() => expect(messageTriggerStatus(workflow.id).state).toBe("listening"));
}

/** Sends something to the webhook, as the service would; returns the answer's status. */
async function deliver({
  service,
  body,
  key,
}: {
  service: string;
  body: unknown;
  key: string;
}): Promise<number> {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const signature = createHmac("sha256", key).update(text).digest("hex");
  const request = new Request(`https://hooks.example.com/api/hooks/messages/${service}`, {
    method: "POST",
    headers:
      service === "viber"
        ? { "x-viber-content-signature": signature }
        : { "x-hub-signature-256": `sha256=${signature}` },
    body: text,
  });

  try {
    return (await POST({ params: { service }, request } as never)).status;
  } catch (error) {
    return (error as { status: number }).status;
  }
}

const whatsapp = (
  text: string,
  {
    number = NUMBER,
    sentAt = Date.now(),
    id = `wamid.${messageCount++}`,
    sender = { from: "447700900123" } as Record<string, string>,
  } = {},
) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "1",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550783881", phone_number_id: number },
            contacts: [{ profile: { name: "Ada" }, wa_id: sender.from, user_id: "GB.123" }],
            messages: [
              {
                ...sender,
                from_user_id: "GB.123",
                id,
                timestamp: String(Math.floor(sentAt / 1000)),
                type: "text",
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

const deliverWhatsApp = (
  body: unknown,
  key = ENVIRONMENT.SECRET_META_CLIENT_SECRET,
) =>
  deliver({
    service: "whatsapp",
    body,
    key,
  });

const onWhatsApp = (
  id: string,
  trigger: Partial<MessageTrigger> = {},
) =>
  workflowFor(id, {
    service: "whatsapp",
    phoneNumberId: NUMBER,
    chats: "447700900123",
    ...trigger,
  });

describe("WhatsApp messages", () => {
  it("run the workflow and are answered", async () => {
    await connect(onWhatsApp("wa-answer"));
    expect(messageTriggerStatus("wa-answer")).toMatchObject({
      service: "whatsapp",
      bot: "Acme, +1 555 078 3881",
      webhook: { address: "https://hooks.example.com/api/hooks/messages/whatsapp", received: false },
    });
    expect(await deliverWhatsApp(whatsapp("hello äöå"))).toBe(200);
    await vi.waitFor(() => expect(callsTo("/messages")).toHaveLength(1));
    expect(callsTo("/messages")[0]).toMatchObject({
      to: "447700900123",
      text: { body: "Ada (447700900123) said hello äöå" },
    });
    expect(messageTriggerStatus("wa-answer").webhook?.received).toBe(true);
    expect(await listRuns("wa-answer")).toMatchObject([{ trigger: "message", ok: true }]);
  });

  it("are refused when they aren't signed with the app's secret", async () => {
    await connect(onWhatsApp("wa-forged", { from: "anyone" }));
    expect(await deliverWhatsApp(whatsapp("hi"), "another-secret")).toBe(403);

    const unsigned = new Request("https://hooks.example.com/", {
      method: "POST",
      body: JSON.stringify(whatsapp("hi")),
    });

    await expect(
      (async () => POST({ params: { service: "whatsapp" }, request: unsigned } as never))(),
    ).rejects.toMatchObject({ status: 403 });
    expect(await listRuns("wa-forged")).toEqual([]);
  });

  it("run once when they're sent again, and not at all when they're old or for another number", async () => {
    await connect(onWhatsApp("wa-again"));
    const message = whatsapp("once");

    for (const body of [
      whatsapp("old", { sentAt: Date.now() - 3_600_000 }),
      whatsapp("other number", { number: "999" }),
      message,
      message,
    ]) {
      expect(await deliverWhatsApp(body)).toBe(200);
    }

    await vi.waitFor(() => expect(callsTo("/messages")).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await listRuns("wa-again")).toHaveLength(1);
    expect(callsTo("/messages")[0]).toMatchObject({ text: { body: expect.stringContaining("said once") } });
  });

  it("from people who hide their number are answered by their id, once they're listed", async () => {
    await connect(onWhatsApp("wa-hidden", { chats: "GB.123" }));
    await deliverWhatsApp(whatsapp("hi", { sender: {} }));
    await vi.waitFor(() => expect(callsTo("/messages")).toHaveLength(1));
    expect(callsTo("/messages")[0]).toMatchObject({ recipient: "GB.123" });
    await deliverWhatsApp(whatsapp("hi", { sender: { from: "15551234567" } }));
    await vi.waitFor(() =>
      expect(messageTriggerStatus("wa-hidden").ignored).toEqual([{ chat: "15551234567", name: "Ada" }]),
    );
  });

  it("are left alone once the trigger is off, and delivery reports always", async () => {
    await connect(onWhatsApp("wa-off"));
    expect(
      await deliverWhatsApp({
        object: "whatsapp_business_account",
        entry: [{ changes: [{ field: "messages", value: { statuses: [{ id: "x", status: "read" }] } }] }],
      }),
    ).toBe(200);
    expect(await deliverWhatsApp("null")).toBe(200);
    stopAllMessageTriggers();
    expect(await deliverWhatsApp(whatsapp("hi"))).toBe(403);
    expect(await listRuns("wa-off")).toEqual([]);
  });

  it("need the address checked with the verify token", async () => {
    await connect(onWhatsApp("wa-verify"));
    const { verifyToken } = messageTriggerStatus("wa-verify").webhook!;
    const check = async (
      token: string,
      service = "whatsapp",
    ) => {
      const query = new URLSearchParams({
        "hub.mode": "subscribe",
        "hub.challenge": "1158201444",
        "hub.verify_token": token,
      });
      return GET({
        params: { service },
        url: new URL(`https://hooks.example.com/api/hooks/messages/${service}?${query}`),
      } as never);
    };

    expect(verifyToken).not.toContain(ENVIRONMENT.SECRET_META_CLIENT_SECRET);
    const verified = await check(verifyToken!);

    expect(await verified.text()).toBe("1158201444");
    expect(verified.headers.get("content-type")).toBe("text/plain");
    await expect(check("wrong")).rejects.toMatchObject({ status: 403 });
    await expect(check(verifyToken!, "viber")).rejects.toMatchObject({ status: 403 });
    await expect(check(verifyToken!, "constructor")).rejects.toMatchObject({ status: 404 });
  });

  it("say what's missing, without the secrets", async () => {
    net.routes[`GET ${GRAPH}/${NUMBER}`] = () => reply({ error: { message: "Bad token wa-token" } }, 401);
    syncMessageTrigger(onWhatsApp("wa-wrong"));
    await vi.waitFor(() => expect(messageTriggerStatus("wa-wrong").state).toBe("failed"));
    expect(messageTriggerStatus("wa-wrong").error).toContain("WhatsApp refused");
    expect(messageTriggerStatus("wa-wrong").error).not.toContain("wa-token");
    delete process.env.SECRET_META_CLIENT_SECRET;
    syncMessageTrigger(onWhatsApp("wa-wrong"));
    expect(messageTriggerStatus("wa-wrong").error).toContain("SECRET_META_CLIENT_SECRET");
  });
});

describe("Messenger messages", () => {
  const messaging = (message: Record<string, unknown>) => ({
    object: "page",
    entry: [
      { id: PAGE, messaging: [{ sender: { id: "77" }, recipient: { id: PAGE }, timestamp: Date.now(), message }] },
    ],
  });
  const send = (body: unknown) =>
    deliver({
      service: "messenger",
      body,
      key: ENVIRONMENT.SECRET_META_CLIENT_SECRET,
    });
  const onMessenger = async (id: string) =>
    workflowFor(id, {
      service: "messenger",
      page: PAGE,
      chats: "77",
      account: await connectAccount({
        provider: "meta",
        id: "1",
        name: "Ada",
        extra: { pages: [{ id: PAGE, name: "Acme Page", accessToken: "page-token" }] },
      }),
    });

  it("are asked for next to what the app already gets, run the workflow and are answered", async () => {
    await connect(await onMessenger("ms-answer"));
    expect(messageTriggerStatus("ms-answer").bot).toBe("Acme Page");
    expect(callsTo("/subscribed_apps")).toEqual([{ subscribed_fields: "feed,messages" }]);
    expect(
      await send(
        messaging({
          mid: "m_echo",
          text: "mine",
          is_echo: true,
        }),
      ),
    ).toBe(200);
    expect(
      await send(
        messaging({
          mid: "m_1",
          text: "hello",
        }),
      ),
    ).toBe(200);
    await vi.waitFor(() => expect(callsTo("/messages")).toHaveLength(1));
    expect(callsTo("/messages")[0]).toMatchObject({
      recipient: { id: "77" },
      messaging_type: "RESPONSE",
      message: { text: "Ada Lovelace (77) said hello" },
    });
    expect(await listRuns("ms-answer")).toHaveLength(1);
  });

  it("carry the sender's id when Meta doesn't tell the name", async () => {
    net.routes[`GET ${GRAPH}/77`] = () => reply({ error: { message: "No permission" } }, 403);
    await connect(await onMessenger("ms-nameless"));
    await send(
      messaging({
        mid: "m_2",
        text: "hello",
      }),
    );
    await vi.waitFor(() => expect(callsTo("/messages")).toHaveLength(1));
    expect(callsTo("/messages")[0]).toMatchObject({ message: { text: "77 (77) said hello" } });
  });
});

describe("Viber messages", () => {
  const onViber = (id: string) =>
    workflowFor(id, {
      service: "viber",
      chats: "01234567890A=",
    });
  /** Written out, since its message ids are too long for a JavaScript number. */
  const message = (token: string) =>
    `{"event":"message","timestamp":${Date.now()},"message_token":${token},"sender":{"id":"01234567890A=","name":"Ada"},"message":{"type":"text","text":"hello"}}`;
  const send = (body: unknown) =>
    deliver({
      service: "viber",
      body,
      key: ENVIRONMENT.SECRET_VIBER_TOKEN,
    });

  it("come here once the bot is pointed at this app, run the workflow and are answered", async () => {
    // Viber calls the address before it accepts it.
    net.routes[`POST ${VIBER}/set_webhook`] = async () =>
      reply({
        status:
          (await send({
            event: "webhook",
            timestamp: 1,
            message_token: 2,
          })) === 200
            ? 0
            : 1,
      });
    await connect(onViber("vb-answer"));
    expect(callsTo("/set_webhook")).toEqual([
      { url: "https://hooks.example.com/api/hooks/messages/viber", event_types: [], send_name: true },
    ]);
    // These two are the same number to JavaScript.
    await send(message("4912661846655238145"));
    await send(message("4912661846655238146"));
    await vi.waitFor(() => expect(callsTo("/send_message")).toHaveLength(2));
    expect(callsTo("/send_message")[0]).toMatchObject({
      receiver: "01234567890A=",
      sender: { name: "Acme bot" },
      text: "Ada (01234567890A=) said hello",
    });
  });

  it("are trusted by the signature in Viber's documentation", () => {
    const body = [
      "{  ",
      '   "event":"delivered",',
      '   "timestamp":1457764197627,',
      '   "message_token":491266184665523145,',
      '   "user_id":"01234567890A="',
      "}",
    ].join("\r\n");
    const signature = "b8046cb85baaa7909d211779da609db0bd4e3c3cf63620a66a80b3e0a4228357";
    const key = "4453b6ac12345678-e02c5f12174805f9-daec9cbb5448c51f";

    expect(
      isSigned(
        {
          body: Buffer.from(body),
          signature,
        },
        key,
      ),
    ).toBe(true);
    expect(
      isSigned(
        {
          body: Buffer.from(`${body} `),
          signature,
        },
        key,
      ),
    ).toBe(false);
    expect(
      isSigned(
        {
          body: Buffer.from(body),
          signature,
        },
        "",
      ),
    ).toBe(false);
  });

  it("leave a bot alone that already sends here, and need a public address", async () => {
    net.routes[`POST ${VIBER}/get_account_info`] = () =>
      reply({
        status: 0,
        name: "Acme bot",
        webhook: "https://hooks.example.com/api/hooks/messages/viber",
      });
    await connect(onViber("vb-set"));
    expect(callsTo("/set_webhook")).toEqual([]);
    delete process.env.WEBHOOK_ORIGIN;
    syncMessageTrigger(onViber("vb-set"));
    await vi.waitFor(() => expect(messageTriggerStatus("vb-set").error).toContain("WEBHOOK_ORIGIN"));
    expect(messageTriggerStatus("vb-set").webhook?.address).toBe("/api/hooks/messages/viber");
  });
});
