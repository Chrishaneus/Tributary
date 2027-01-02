import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AzureConfig } from "#lib/common/types";
import {
  parseConnectionString,
  runAzure,
  serviceBusToken,
  sharedKeyAuthorization,
} from "#lib/server/nodes/cloud/azure.ts";
import { createHmac } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => AbortSignal.timeout(10_000);
const KEY = Buffer.from("a test account key of some length").toString("base64");

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

let seen: Seen[] = [];
let reply: {
  status: number;
  headers?: Record<string, string>;
  body: string;
} = { status: 200, body: "" };

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }

    seen.push({
      method: request.method!,
      url: request.url!,
      headers: request.headers,
      body: Buffer.concat(chunks).toString(),
    });
    response.writeHead(reply.status, reply.headers ?? {}).end(reply.body);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SECRET_AZURE_STORAGE_CONNECTION_STRING = `DefaultEndpointsProtocol=http;AccountName=acct;AccountKey=${KEY};BlobEndpoint=${base}/acct;`;
  process.env.SECRET_AZURE_SAS = `BlobEndpoint=${base}/acct;SharedAccessSignature=sv=2021-12-02&ss=b&sig=c2lnbmF0dXJl`;
  process.env.SECRET_AZURE_SERVICEBUS_CONNECTION_STRING =
    "Endpoint=sb://shop.servicebus.windows.net/;SharedAccessKeyName=send-only;SharedAccessKey=bus-key-value=";
  process.env.SECRET_FN_KEY = "function-key-value";
});

afterAll(() => {
  server.close();
  for (const name of ["AZURE_STORAGE_CONNECTION_STRING", "AZURE_SAS", "AZURE_SERVICEBUS_CONNECTION_STRING", "FN_KEY"]) {
    delete process.env[`SECRET_${name}`];
  }
});
afterEach(() => {
  seen = [];
  reply = { status: 200, body: "" };
  vi.restoreAllMocks();
});

const config = (patch: Partial<AzureConfig>): AzureConfig => ({ ...NODE_DEFAULTS.azure.config, ...patch });
const run = (
  patch: Partial<AzureConfig>,
  filled: Partial<{
    blob: string;
    content: string;
    url: string;
  }> = {},
) =>
  runAzure({
    config: config(patch),
    filled: { blob: "", content: "", url: "", ...filled },
    input: "the input",
    signal: signal(),
    policy: open,
  });

describe("connection strings", () => {
  it("keeps the = signs inside values", () => {
    expect(parseConnectionString("AccountName=a;AccountKey=abc==;EndpointSuffix=core.windows.net")).toEqual({
      AccountName: "a",
      AccountKey: "abc==",
      EndpointSuffix: "core.windows.net",
    });
  });

  it("explains one that isn't a storage connection string", async () => {
    process.env.SECRET_AZURE_BAD = "just-some-value";
    await expect(
      run(
        {
          storageSecret: "AZURE_BAD",
          container: "c",
        },
        { blob: "b" },
      ),
    ).rejects.toThrow("SECRET_AZURE_BAD isn't a storage connection string");
    delete process.env.SECRET_AZURE_BAD;
  });
});

describe("SharedKey signing", () => {
  it("signs the method, headers and canonical resource", () => {
    const url = new URL("https://acct.blob.core.windows.net/reports/a.csv?restype=container&comp=list&prefix=x");
    const headers = { "x-ms-date": "Wed, 23 Dec 2026 10:00:00 GMT", "x-ms-version": "2021-12-02" };
    const expected = [
      "GET",
      ...Array(11).fill(""),
      "x-ms-date:Wed, 23 Dec 2026 10:00:00 GMT\nx-ms-version:2021-12-02\n/acct/reports/a.csv\ncomp:list\nprefix:x\nrestype:container",
    ].join("\n");
    const signature = createHmac("sha256", Buffer.from(KEY, "base64")).update(expected).digest("base64");

    expect(
      sharedKeyAuthorization({
        account: { name: "acct", key: KEY },
        method: "GET",
        url,
        headers,
      }),
    ).toBe(`SharedKey acct:${signature}`);
  });
});

describe("Azure node, Blob Storage", () => {
  it("reads a blob with a signed request", async () => {
    reply = { status: 200, headers: { "content-type": "text/csv" }, body: "a,b\n" };
    const result = await run(
      {
        action: "blob-get",
        container: "reports",
      },
      { blob: "2026/day one.csv" },
    );

    expect(result).toEqual({
      text: "a,b\n",
      meta: { container: "reports", blob: "2026/day one.csv", bytes: 4, contentType: "text/csv" },
    });
    expect(seen[0].url).toBe("/acct/reports/2026/day%20one.csv");
    expect(seen[0].headers.authorization).toMatch(/^SharedKey acct:[A-Za-z0-9+/]+=*$/);
    expect(seen[0].headers["x-ms-version"]).toBe("2021-12-02");
  });

  it("writes a block blob and passes the input on", async () => {
    reply = { status: 201, headers: { etag: '"0x8D"' }, body: "" };
    const result = await run(
      {
        action: "blob-put",
        container: "reports",
      },
      {
        blob: "a.json",
        content: '{"n":1}',
      },
    );

    expect(result).toEqual({
      text: "the input",
      meta: { container: "reports", blob: "a.json", bytes: 7, etag: "0x8D" },
    });
    expect(seen[0]).toMatchObject({
      method: "PUT",
      body: '{"n":1}',
    });
    expect(seen[0].headers["x-ms-blob-type"]).toBe("BlockBlob");
    expect(seen[0].headers["content-type"]).toBe("application/json");
    expect(seen[0].headers["content-length"]).toBe("7");
  });

  it("uses a SAS token instead of a key", async () => {
    reply = { status: 200, body: "x" };
    await run(
      {
        action: "blob-get",
        container: "reports",
        storageSecret: "AZURE_SAS",
      },
      { blob: "a.txt" },
    );
    expect(seen[0].headers.authorization).toBeUndefined();

    const url = new URL(seen[0].url, base);

    expect(url.searchParams.get("sig")).toBe("c2lnbmF0dXJl");
    expect(url.searchParams.get("sv")).toBe("2021-12-02");
  });

  it("lists one folder, with its subfolders", async () => {
    reply = {
      status: 200,
      body: `<?xml version="1.0" encoding="utf-8"?><EnumerationResults><Prefix>2026/</Prefix><Blobs>
<Blob><Name>2026/b &amp; c.csv</Name><Properties><Last-Modified>Tue, 02 Jun 2026 10:00:00 GMT</Last-Modified><Content-Length>12</Content-Length></Properties></Blob>
<Blob><Name>2026/a.csv</Name><Properties><Last-Modified>Mon, 01 Jun 2026 10:00:00 GMT</Last-Modified><Content-Length>8</Content-Length></Properties></Blob>
<BlobPrefix><Name>2026/june/</Name></BlobPrefix></Blobs><NextMarker /></EnumerationResults>`,
    };
    const result = await run(
      {
        action: "blob-list",
        container: "reports",
      },
      { blob: "2026" },
    );

    expect(JSON.parse(result.text)).toEqual([
      { name: "a.csv", type: "file", size: 8, modified: "2026-06-01T10:00:00.000Z" },
      { name: "b & c.csv", type: "file", size: 12, modified: "2026-06-02T10:00:00.000Z" },
      { name: "june/", type: "folder", size: null, modified: null },
    ]);
    expect(result.meta).toMatchObject({
      prefix: "2026/",
      entries: 3,
      truncated: false,
    });

    const url = new URL(seen[0].url, base);

    expect(url.pathname).toBe("/acct/reports");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      restype: "container",
      comp: "list",
      prefix: "2026/",
    });
  });

  it("shows Azure's error, never the signature", async () => {
    reply = { status: 403, body: "" };
    server.removeAllListeners("request");
    server.on("request", async (request, response) => {
      response
        .writeHead(403)
        .end(
          `<?xml version="1.0"?><Error><Code>AuthenticationFailed</Code><Message>Signature did not match: ${request.headers.authorization}\nRequestId:1</Message></Error>`,
        );
    });

    const error = await run(
      {
        action: "blob-get",
        container: "c",
      },
      { blob: "b" },
    ).catch((error: Error) => error.message);

    expect(error).toMatch(
      /^Azure answered 403: AuthenticationFailed: Signature did not match: SharedKey acct:\[the signature\]/,
    );
    expect(error).toContain("Check the connection string or key secret");
  });
});

describe("Azure node, Functions and Service Bus", () => {
  it("calls a function with its key", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"ok":true}'));
    const result = await run(
      {
        action: "function-call",
        functionKeySecret: "FN_KEY",
      },
      {
        url: "https://app.azurewebsites.net/api/report",
        content: '{"day":1}',
      },
    );

    expect(result.text).toBe('{"ok":true}');

    const [url, init] = fetchMock.mock.calls[0];

    expect(String(url)).toBe("https://app.azurewebsites.net/api/report");
    expect((init!.headers as Record<string, string>)["x-functions-key"]).toBe("function-key-value");
    expect(init!.body).toBe('{"day":1}');
  });

  it("refuses a plain http:// function elsewhere than this machine", async () => {
    await expect(run({ action: "function-call" }, { url: "http://example.com/api/x" })).rejects.toThrow(
      "must start with https://",
    );
  });

  it("sends a Service Bus message with a SAS token", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 201 }));
    const result = await run(
      {
        action: "servicebus-send",
        queue: "orders",
      },
      { content: "order 42" },
    );

    expect(result).toEqual({
      text: "the input",
      meta: { queue: "orders", namespace: "shop.servicebus.windows.net" },
    });

    const [url, init] = fetchMock.mock.calls[0];

    expect(String(url)).toBe("https://shop.servicebus.windows.net/orders/messages");
    expect((init!.headers as Record<string, string>).authorization).toMatch(
      /^SharedAccessSignature sr=https%3A%2F%2Fshop\.servicebus\.windows\.net%2Forders&sig=[^&]+&se=\d+&skn=send-only$/,
    );
  });

  it("makes the SAS token as Microsoft documents it", () => {
    const now = Date.UTC(2026, 11, 23);
    const expiry = now / 1000 + 600;
    const encodedResource = encodeURIComponent("https://shop.servicebus.windows.net/orders");
    const itemSignal = createHmac("sha256", "the-key").update(`${encodedResource}\n${expiry}`).digest("base64");

    expect(
      serviceBusToken({
        resource: "https://shop.servicebus.windows.net/orders",
        keyName: "send",
        key: "the-key",
        now,
      }),
    ).toBe(`SharedAccessSignature sr=${encodedResource}&sig=${encodeURIComponent(itemSignal)}&se=${expiry}&skn=send`);
  });
});
