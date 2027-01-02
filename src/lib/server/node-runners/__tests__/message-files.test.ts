// Files sent by the messaging nodes: from the node's settings to the requests each service gets.
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { NodeConfigMap, TestMessageKind } from "#lib/common/types";
import { messagingRunners } from "#lib/server/node-runners/messaging.ts";
import {
  connectAccount,
  fakeNetwork,
  reply,
  signal,
} from "#lib/testing/social.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

const net = fakeNetwork();

beforeAll(async () => {
  const folder = path.join(testFolder, "files");

  await mkdir(folder, { recursive: true });
  for (const name of ["cat.jpg", "fun.gif", "clip.mp4", "note.ogg", "song.mp3", "report.pdf"]) {
    await writeFile(path.join(folder, name), name);
  }

  await writeFile(path.join(folder, "large.jpg"), Buffer.alloc(11 * 1024 * 1024));
  process.env.SECRET_FILE_TOKEN = "12:token";
  process.env.SECRET_FILE_HOOK = "https://discord.test/api/webhooks/1/x";
});

afterAll(() => {
  delete process.env.SECRET_FILE_TOKEN;
  delete process.env.SECRET_FILE_HOOK;
});

const run = <K extends TestMessageKind>(
  kind: K,
  config: Partial<NodeConfigMap[K]>,
) =>
  messagingRunners[kind]({ ...NODE_DEFAULTS[kind].config, text: "Look", ...config } as NodeConfigMap[K], {
    input: "the input",
    signal: signal(),
    fill: (text) => text.replace("{{input}}", "cat"),
  });

/** What an uploaded file was called, its type, and its content. */
const uploaded = async (file: File | undefined) => file && [file.name, file.type, await file.text()];

describe("Telegram", () => {
  const send = (config: Partial<NodeConfigMap["telegram"]>) =>
    run("telegram", {
      tokenSecret: "FILE_TOKEN",
      chatId: "42",
      ...config,
    });

  it("sends a photo with the text as its caption, and passes the input on", async () => {
    net.routes["https://api.telegram.org/bot12:token/sendPhoto"] = () =>
      reply({
        ok: true,
        result: { message_id: 7, chat: { id: 42, title: "Team" } },
      });
    const result = await send({
      file: "{{input}}.jpg",
      replyTo: "5",
      silent: true,
    });

    expect(result).toEqual({
      output: "the input",
      meta: { chat: "Team", messageId: 7, file: "cat.jpg", fileBytes: 7 },
    });
    // fetch writes the form's own content type, with its boundary.
    expect(net.calls[0].headers).toEqual({});
    expect(net.calls[0].form).toEqual({
      chat_id: "42",
      caption: "Look",
      disable_notification: "true",
      reply_parameters: '{"message_id":5,"allow_sending_without_reply":true}',
    });
    expect(await uploaded(net.calls[0].files?.photo)).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);
  });

  it.each([
    ["fun.gif", "sendAnimation", "animation"],
    ["clip.mp4", "sendVideo", "video"],
    ["note.ogg", "sendVoice", "voice"],
    ["song.mp3", "sendAudio", "audio"],
    ["report.pdf", "sendDocument", "document"],
    // Telegram takes photos up to 10 MB.
    ["large.jpg", "sendDocument", "document"],
  ])("sends %s with %s", async (file, method, field) => {
    net.routes[`https://api.telegram.org/bot12:token/${method}`] = () =>
      reply({
        ok: true,
        result: { message_id: 7, chat: { id: 42 } },
      });
    await send({
      file,
      text: "",
    });
    expect(net.calls[0].files?.[field].name).toBe(file);
    expect(net.calls[0].form).toEqual({ chat_id: "42" });
  });

  it("refuses a caption that's too long", async () => {
    await expect(
      send({
        file: "cat.jpg",
        text: "x".repeat(1025),
      }),
    ).rejects.toThrow("Telegram captions can be at most 1024 characters; this one has 1025.");
  });
});

describe("WhatsApp", () => {
  const send = (config: Partial<NodeConfigMap["whatsapp"]>) => {
    net.routes["https://graph.facebook.com/"] = (call) =>
      reply(call.url.endsWith("/media") ? { id: "media-1" } : { messages: [{ id: "wamid.1" }] });

    return run("whatsapp", {
      tokenSecret: "FILE_TOKEN",
      phoneNumberId: "555",
      to: "+447700900123",
      ...config,
    });
  };

  it("uploads a file, then sends it with its caption", async () => {
    await send({ file: "cat.jpg" });
    expect(net.calls.map(({ url }) => url.split("/").pop())).toEqual(["media", "messages"]);
    expect(net.calls[0].form).toEqual({
      messaging_product: "whatsapp",
      type: "image/jpeg",
    });
    expect(await uploaded(net.calls[0].files?.file)).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);
    expect(net.calls[1].json).toMatchObject({
      type: "image",
      image: { id: "media-1", caption: "Look" },
    });

    await send({
      file: "report.pdf",
      text: "",
    });
    expect(net.calls[3].json).toMatchObject({
      type: "document",
      document: { id: "media-1", filename: "report.pdf" },
    });
  });

  it("refuses what WhatsApp would, before uploading it", async () => {
    await expect(send({ file: "note.ogg" })).rejects.toThrow("WhatsApp shows no text with a sound");
    await expect(send({ file: "large.jpg" })).rejects.toThrow("WhatsApp takes image files up to 5 MB");
    await expect(
      send({
        mode: "template",
        template: "t",
        file: "note.ogg",
      }),
    ).rejects.toThrow("not a sound");
    expect(net.calls).toEqual([]);
  });

  it("fills in a template's header and buttons", async () => {
    await send({
      mode: "template",
      template: "shipped",
      file: "report.pdf",
      params: "Ada",
      buttons: "url: order-12\n\nreply: STOP",
    });
    expect(net.calls[1].json?.template).toEqual({
      name: "shipped",
      language: { code: "en_US" },
      components: [
        { type: "header", parameters: [{ type: "document", document: { id: "media-1", filename: "report.pdf" } }] },
        { type: "body", parameters: [{ type: "text", text: "Ada" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "order-12" }] },
        { type: "button", sub_type: "quick_reply", index: "2", parameters: [{ type: "payload", payload: "STOP" }] },
      ],
    });

    await send({
      mode: "template",
      template: "hello",
      headerText: "Ada",
    });
    expect(net.calls[2].json?.template).toMatchObject({
      components: [{ type: "header", parameters: [{ type: "text", text: "Ada" }] }],
    });
    await expect(
      send({
        mode: "template",
        template: "t",
        buttons: "STOP",
      }),
    ).rejects.toThrow('"STOP" is neither');
  });
});

describe("Messenger", () => {
  const connect = () =>
    connectAccount({
      provider: "meta",
      id: "1",
      name: "Ada",
      extra: { pages: [{ id: "77", name: "Shop", accessToken: "page-token" }] },
    });

  it("sends the file, then the text in a message of its own", async () => {
    const account = await connect();

    net.routes["https://graph.facebook.com/"] = () =>
      reply({
        message_id: `m${net.calls.length}`,
        recipient_id: "9",
      });
    const result = await run("messenger", {
      account,
      page: "77",
      recipient: "9",
      file: "report.pdf",
    });

    expect(net.calls[0].form).toEqual({
      recipient: '{"id":"9"}',
      messaging_type: "RESPONSE",
      message: '{"attachment":{"type":"file","payload":{}}}',
    });
    expect(net.calls[0].headers["content-type"]).toBeUndefined();
    expect(await uploaded(net.calls[0].files?.filedata)).toEqual(["report.pdf", "application/pdf", "report.pdf"]);
    expect(net.calls[1].json).toMatchObject({ message: { text: "Look" } });
    expect(result.meta).toMatchObject({
      messageId: "m2",
      file: "report.pdf",
    });

    await run("messenger", {
      account,
      page: "77",
      recipient: "9",
      file: "cat.jpg",
      text: "",
    });
    expect(net.calls).toHaveLength(3);
  });

  it("says so when only the text failed", async () => {
    const account = await connect();

    net.routes["https://graph.facebook.com/"] = (call) =>
      call.files ? reply({ message_id: "m1" }) : reply({ error: { message: "Too fast", code: 4 } }, 429);
    await expect(
      run("messenger", {
        account,
        page: "77",
        recipient: "9",
        file: "cat.jpg",
      }),
    ).rejects.toThrow("The file was sent, but sending the text failed (429): Too fast.");
  });
});

describe("Viber", () => {
  const send = (config: Partial<NodeConfigMap["viber"]>) =>
    run("viber", {
      tokenSecret: "FILE_TOKEN",
      receivers: "a1",
      ...config,
    });

  it("gives Viber the file's address, with what it needs to know about the file", async () => {
    net.routes["https://cdn.test/"] = () => new Response("12345");
    net.routes["https://chatapi.viber.com/"] = () =>
      reply({
        status: 0,
        message_token: 1,
      });

    await send({ file: "https://cdn.test/cat.jpg" });
    expect(net.calls[1].json).toMatchObject({
      type: "picture",
      text: "Look",
      media: "https://cdn.test/cat.jpg",
    });

    net.calls.length = 0;
    await send({ file: "https://cdn.test/report.pdf" });
    expect(net.calls.slice(1).map(({ json }) => json)).toMatchObject([
      { type: "file", media: "https://cdn.test/report.pdf", size: 5, file_name: "report.pdf" },
      { type: "text", text: "Look" },
    ]);

    net.calls.length = 0;
    await send({
      file: "https://cdn.test/clip.mp4",
      text: "",
    });
    expect(net.calls.slice(1).map(({ json }) => json)).toMatchObject([{ type: "video", size: 5 }]);
  });

  it("can't send from the files folder", async () => {
    await expect(send({ file: "cat.jpg" })).rejects.toThrow("Viber fetches the file itself");
  });
});

describe("Discord", () => {
  it("posts the file with the message", async () => {
    net.routes["https://discord.test/"] = () => reply({ id: "1" });
    await run("discord", {
      webhookSecret: "FILE_HOOK",
      file: "cat.jpg",
    });
    expect(net.calls[0].form).toEqual({ payload_json: '{"content":"Look"}' });
    expect(await uploaded(net.calls[0].files?.["files[0]"])).toEqual(["cat.jpg", "image/jpeg", "cat.jpg"]);

    net.routes["https://discord.test/"] = () => reply({ message: "Request entity too large" }, 413);
    await expect(
      run("discord", {
        webhookSecret: "FILE_HOOK",
        file: "cat.jpg",
        text: "",
      }),
    ).rejects.toThrow("The file is too large for this server.");
  });
});

describe("Teams", () => {
  it("shows an image under the text, as a connected account", async () => {
    const account = await connectAccount({
      provider: "microsoft",
      id: "1",
      name: "Ada",
    });
    const config = { via: "account", account, action: "chat", chat: "19:abc@thread.v2" } as const;

    net.routes["https://graph.microsoft.com/"] = () => reply({ id: "m1" });
    await run("teams", {
      ...config,
      text: "1 < 2\nok",
      file: "cat.jpg",
    });
    expect(net.calls[0].json).toEqual({
      body: {
        contentType: "html",
        content: '<div>1 &lt; 2<br>ok</div><img src="../hostedContents/1/$value" alt="cat.jpg">',
      },
      hostedContents: [
        {
          "@microsoft.graph.temporaryId": "1",
          contentBytes: Buffer.from("cat.jpg").toString("base64"),
          contentType: "image/jpeg",
        },
      ],
    });

    await expect(
      run("teams", {
        ...config,
        file: "report.pdf",
      }),
    ).rejects.toThrow("can only hold images");
    await expect(
      run("teams", {
        ...config,
        file: "large.jpg",
      }),
    ).rejects.toThrow("up to 4 MB");
  });
});
