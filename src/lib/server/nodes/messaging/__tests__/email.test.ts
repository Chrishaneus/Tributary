import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { parseRecipients, sendEmail } from "#lib/server/nodes/messaging/email.ts";
import type { EmailRequest } from "#lib/server/nodes/messaging/types.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";

/** A local SMTP server that accepts any login and keeps what it receives. */
const received: {
  from: string;
  to: string[];
  data: string;
  user?: string;
}[] = [];

let server: SMTPServer;
let port = 0;

beforeAll(async () => {
  server = new SMTPServer({
    disabledCommands: ["STARTTLS"],
    authOptional: true,
    onAuth: (
      auth,
      _session,
      done,
    ) => done(null, { user: auth.username }),
    onData(
      stream,
      session,
      done,
    ) {
      let data = "";

      stream.on("data", (chunk: Buffer) => (data += chunk.toString()));
      stream.on("end", () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
          to: session.envelope.rcptTo.map((recipient) => recipient.address),
          data,
          user: session.user as string | undefined,
        });
        done();
      });
    },
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.server.address() as AddressInfo).port;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
afterEach(() => {
  received.length = 0;
  delete process.env.SECRET_SMTP_URL;
});

const open = { blockPrivate: false, allowedHosts: [] };
const request = (patch: Partial<EmailRequest> = {}): EmailRequest => ({
  to: "ann@example.com, bo@example.com",
  subject: "Daily digest",
  body: "Three new items.",
  html: false,
  from: "",
  smtpSecret: "SMTP_URL",
  ...patch,
});

const useServer = () => (process.env.SECRET_SMTP_URL = `smtp://robot%40example.com:pw@127.0.0.1:${port}`);

describe("Email node", () => {
  it("sends through the SMTP server from the secret, logging in", async () => {
    useServer();
    const sent = await sendEmail(request(), new AbortController().signal, open);

    expect(sent.to).toEqual(["ann@example.com", "bo@example.com"]);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      from: "robot@example.com",
      to: ["ann@example.com", "bo@example.com"],
    });
    expect(received[0].user).toBe("robot@example.com");
    expect(received[0].data).toContain("Subject: Daily digest");
    expect(received[0].data).toContain("Three new items.");
  });

  it("sends HTML with a plain-text copy", async () => {
    useServer();
    await sendEmail(
      request({
        body: "<p>Hello <b>team</b></p>",
        html: true,
      }),
      new AbortController().signal,
      open,
    );
    expect(received[0].data).toContain("text/html");
    expect(received[0].data).toContain("Hello team");
  });

  it("attaches a file", async () => {
    useServer();
    await sendEmail(
      request({ file: { name: "day.csv", type: "text/csv", kind: "file", bytes: Buffer.from("a,b") } }),
      new AbortController().signal,
      open,
    );
    expect(received[0].data).toMatch(/Content-Type: text\/csv; name=day.csv/);
    expect(received[0].data).toMatch(/Content-Disposition: attachment; filename=day.csv/);
    expect(received[0].data).toContain(Buffer.from("a,b").toString("base64"));
  });

  it("passes its input on in a workflow", async () => {
    useServer();
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("e", "email", {
          to: "ann@example.com",
          subject: "Re: {{input}}",
          body: "About {{input}}",
        }),
        node("o", "output"),
      ],
      [edge("t", "e"), edge("e", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "invoice 7",
      report: recorded.emit,
      signal: new AbortController().signal,
    });
    expect(recorded.end().outputs.o).toBe("invoice 7");
    expect(received[0].data).toContain("Subject: Re: invoice 7");
  });

  it("checks recipients before sending", () => {
    expect(() => parseRecipients(" ")).toThrow(/at least one/);
    expect(() => parseRecipients("ann@example.com, not-an-address")).toThrow(/"not-an-address" isn't an email/);
    expect(() => parseRecipients(Array.from({ length: 21 }, (_, i) => `u${i}@x.test`).join(","))).toThrow(/at most 20/);
  });

  it("explains a missing or wrong SMTP secret without showing it", async () => {
    await expect(sendEmail(request(), new AbortController().signal, open)).rejects.toThrow(/SECRET_SMTP_URL/);
    process.env.SECRET_SMTP_URL = "https://user:hunter2@mail.example.com";
    const error = await sendEmail(request(), new AbortController().signal, open).catch((error: Error) => error);

    expect(String(error)).toMatch(/must start with smtp/);
    expect(String(error)).not.toContain("hunter2");
  });

  it("follows the network rules for the mail server", async () => {
    process.env.SECRET_SMTP_URL = `smtp://user:pw@127.0.0.1:${port}`;
    await expect(
      sendEmail(request({ from: "me@example.com" }), new AbortController().signal, {
        blockPrivate: true,
        allowedHosts: [],
      }),
    ).rejects.toThrow(/private or local/);
    expect(received).toHaveLength(0);
  });

  it("checks the address that the server's name stands for", async () => {
    process.env.SECRET_SMTP_URL = `smtp://user:pw@localhost:${port}`;
    await expect(
      sendEmail(request({ from: "me@example.com" }), new AbortController().signal, {
        blockPrivate: true,
        allowedHosts: [],
      }),
    ).rejects.toThrow(/private or local/);
    expect(received).toHaveLength(0);
  });

  it("asks a server with TLS for the certificate of its name", async () => {
    const names: string[] = [];
    const secure = new SMTPServer({
      secure: true,
      authOptional: true,
      SNICallback: (
        name,
        done,
      ) => {
        names.push(name);
        done(null);
      },
    });

    // It reports that the client hung up.
    secure.on("error", () => {});
    await new Promise<void>((resolve) => secure.listen(0, "127.0.0.1", resolve));
    process.env.SECRET_SMTP_URL = `smtps://localhost:${(secure.server.address() as AddressInfo).port}`;

    // The server's certificate is a self-signed one.
    await expect(sendEmail(request({ from: "me@example.com" }), new AbortController().signal, open)).rejects.toThrow(
      /certificate/,
    );
    expect(names).toEqual(["localhost"]);
    await new Promise<void>((resolve) => secure.close(() => resolve()));
  });
});
