import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { AwsConfig } from "#lib/common/types.ts";
import { runAws } from "#lib/server/nodes/cloud/aws.ts";
import { MAX_OBJECT_BYTES } from "#lib/server/nodes/cloud/common.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => AbortSignal.timeout(10_000);

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

let seen: Seen[] = [];

/** What the fake service answers next: status, headers and body. */
let reply: {
  status: number;
  headers?: Record<string, string>;
  body: string | Buffer;
} = { status: 200, body: "" };

let server: Server;
let endpoint: string;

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
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SECRET_AWS_ACCESS_KEY_ID = "AKIDEXAMPLE";
  process.env.SECRET_AWS_SECRET_ACCESS_KEY = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
  process.env.SECRET_AWS_SESSION = "session-token-example";
});

afterAll(() => {
  server.close();
  delete process.env.SECRET_AWS_ACCESS_KEY_ID;
  delete process.env.SECRET_AWS_SECRET_ACCESS_KEY;
  delete process.env.SECRET_AWS_SESSION;
});
afterEach(() => {
  seen = [];
  reply = { status: 200, body: "" };
  vi.restoreAllMocks();
});

const config = (patch: Partial<AwsConfig>): AwsConfig => ({ ...NODE_DEFAULTS.aws.config, endpoint, ...patch });
const run = (
  patch: Partial<AwsConfig>,
  key = "",
  content = "",
) =>
  runAws({
    config: config(patch),
    key,
    content,
    input: "the input",
    signal: signal(),
    policy: open,
  });

describe("AWS node, S3", () => {
  it("reads an object as text, signed for S3 in the region", async () => {
    reply = { status: 200, headers: { "content-type": "text/csv" }, body: "a,b\n1,2\n" };
    const result = await run(
      {
        action: "s3-get",
        bucket: "reports",
        region: "eu-west-1",
      },
      "2026/day one.csv",
    );

    expect(result.text).toBe("a,b\n1,2\n");
    expect(result.meta).toMatchObject({
      bucket: "reports",
      bytes: 8,
      contentType: "text/csv",
    });

    const [request] = seen;

    expect(request.method).toBe("GET");
    expect(request.url).toBe("/reports/2026/day%20one.csv");
    expect(request.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-west-1\/s3\/aws4_request, SignedHeaders=[^,]*x-amz-date[^,]*, Signature=[0-9a-f]{64}$/,
    );

    // S3 takes an unsigned body hash over HTTPS; a GET has no body anyway.
    expect(request.headers["x-amz-content-sha256"]).toMatch(/^([0-9a-f]{64}|UNSIGNED-PAYLOAD)$/);

    // The secret key itself is never sent.
    expect(JSON.stringify(request)).not.toContain("wJalrXUtnFEMI");
  });

  it("sends the session token when one is set", async () => {
    reply = { status: 200, body: "ok" };
    await run(
      {
        action: "s3-get",
        bucket: "reports",
        sessionTokenSecret: "AWS_SESSION",
      },
      "a.txt",
    );
    expect(seen[0].headers["x-amz-security-token"]).toBe("session-token-example");
    expect(seen[0].headers.authorization).toContain("x-amz-security-token");
  });

  it("writes an object, marks JSON as JSON, and passes the input on", async () => {
    reply = { status: 200, headers: { etag: '"abc123"' }, body: "" };
    const result = await run(
      {
        action: "s3-put",
        bucket: "reports",
      },
      "out/data.json",
      '{"n": 1}',
    );

    expect(result).toEqual({
      text: "the input",
      meta: { bucket: "reports", key: "out/data.json", bytes: 8, etag: "abc123" },
    });
    expect(seen[0]).toMatchObject({
      method: "PUT",
      url: "/reports/out/data.json",
      body: '{"n": 1}',
    });
    expect(seen[0].headers["content-type"]).toBe("application/json");

    await run(
      {
        action: "s3-put",
        bucket: "reports",
      },
      "out/note.txt",
      "plain words",
    );
    expect(seen[1].headers["content-type"]).toBe("text/plain; charset=utf-8");
  });

  it("refuses to write more than 5 MB", async () => {
    await expect(
      run(
        {
          action: "s3-put",
          bucket: "b",
        },
        "k",
        "x".repeat(MAX_OBJECT_BYTES + 1),
      ),
    ).rejects.toThrow(/larger than 5 MB/);
    expect(seen).toEqual([]);
  });

  it("refuses binary objects and objects over 5 MB", async () => {
    reply = { status: 200, body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]) };
    await expect(
      run(
        {
          action: "s3-get",
          bucket: "b",
        },
        "logo.png",
      ),
    ).rejects.toThrow(/isn't text/);
    reply = { status: 200, body: "x".repeat(MAX_OBJECT_BYTES + 1) };
    await expect(
      run(
        {
          action: "s3-get",
          bucket: "b",
        },
        "big.txt",
      ),
    ).rejects.toThrow(/larger than 5 MB/);
  });

  it("lists one folder, with its subfolders, like the File node", async () => {
    reply = {
      status: 200,
      body: `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult><Name>reports</Name><Prefix>2026/</Prefix><IsTruncated>false</IsTruncated>
<Contents><Key>2026/</Key><Size>0</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>
<Contents><Key>2026/b &amp; c.csv</Key><Size>12</Size><LastModified>2026-06-02T10:00:00.000Z</LastModified></Contents>
<Contents><Key>2026/a.csv</Key><Size>8</Size><LastModified>2026-06-01T10:00:00.000Z</LastModified></Contents>
<CommonPrefixes><Prefix>2026/june/</Prefix></CommonPrefixes>
</ListBucketResult>`,
    };
    const result = await run(
      {
        action: "s3-list",
        bucket: "reports",
      },
      "2026",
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

    const url = new URL(seen[0].url, endpoint);

    expect(url.pathname).toBe("/reports/");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      "list-type": "2",
      delimiter: "/",
      prefix: "2026/",
    });
  });

  it("explains a refused key, showing only AWS's code and message", async () => {
    reply = {
      status: 403,
      body: "<Error><Code>InvalidAccessKeyId</Code><Message>The key does not exist.</Message><AWSAccessKeyId>AKIDEXAMPLE</AWSAccessKeyId><StringToSign>…</StringToSign></Error>",
    };
    const error = await run(
      {
        action: "s3-get",
        bucket: "b",
      },
      "k",
    ).catch((error: Error) => error.message);

    expect(error).toBe(
      "AWS answered 403: InvalidAccessKeyId: The key does not exist. Check the access key secrets, and that the key is allowed to do this.",
    );
  });

  it("names a missing secret without a value", async () => {
    await expect(
      run(
        {
          action: "s3-get",
          bucket: "b",
          accessKeySecret: "NOPE",
        },
        "k",
      ),
    ).rejects.toThrow(/The secret NOPE isn't set/);
  });
});

describe("AWS node, Lambda", () => {
  it("calls the function with a JSON event and returns its result", async () => {
    reply = { status: 200, headers: { "x-amz-executed-version": "$LATEST" }, body: '{"ok":true}' };
    const result = await run(
      {
        action: "lambda-invoke",
        functionName: "resize",
      },
      "",
      '{"size": 2}',
    );

    expect(result).toEqual({
      text: '{"ok":true}',
      meta: { functionName: "resize", version: "$LATEST" },
    });
    expect(seen[0]).toMatchObject({
      method: "POST",
      url: "/2015-03-31/functions/resize/invocations",
      body: '{"size": 2}',
    });
    expect(seen[0].headers.authorization).toContain("/us-east-1/lambda/aws4_request");
  });

  it("sends plain text as a JSON string", async () => {
    reply = { status: 200, body: "null" };
    await run(
      {
        action: "lambda-invoke",
        functionName: "f",
      },
      "",
      "hello there",
    );
    expect(seen[0].body).toBe('"hello there"');
  });

  it("fails when the function threw", async () => {
    reply = {
      status: 200,
      headers: { "x-amz-function-error": "Unhandled" },
      body: '{"errorType":"Error","errorMessage":"Image too small"}',
    };
    await expect(
      run(
        {
          action: "lambda-invoke",
          functionName: "f",
        },
        "",
        "{}",
      ),
    ).rejects.toThrow("The function failed: Error: Image too small");
  });
});

describe("AWS node, SQS", () => {
  it("sends a message and passes the input on", async () => {
    reply = { status: 200, headers: { "content-type": "application/x-amz-json-1.0" }, body: '{"MessageId":"m-1"}' };
    const queueUrl = "https://sqs.us-east-1.amazonaws.com/123456789012/orders";
    const result = await run(
      {
        action: "sqs-send",
        queueUrl,
      },
      "",
      "order 42",
    );

    expect(result).toEqual({
      text: "the input",
      meta: { queueUrl, messageId: "m-1" },
    });
    expect(seen[0].headers["x-amz-target"]).toBe("AmazonSQS.SendMessage");
    expect(JSON.parse(seen[0].body)).toEqual({
      QueueUrl: queueUrl,
      MessageBody: "order 42",
    });
    expect(seen[0].headers.authorization).toContain("/us-east-1/sqs/aws4_request");
  });

  it("shows SQS's JSON error message", async () => {
    reply = {
      status: 400,
      body: '{"__type":"com.amazonaws.sqs#QueueDoesNotExist","message":"The specified queue does not exist."}',
    };
    await expect(
      run(
        {
          action: "sqs-send",
          queueUrl: "https://sqs.us-east-1.amazonaws.com/1/q",
        },
        "",
        "m",
      ),
    ).rejects.toThrow("AWS answered 400: QueueDoesNotExist: The specified queue does not exist.");
  });
});

describe("AWS node, addresses on AWS itself", () => {
  async function urlFor(
    patch: Partial<AwsConfig>,
    key = "k",
  ) {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"MessageId":"x"}'));

    await runAws({
      config: { ...NODE_DEFAULTS.aws.config, ...patch },
      key,
      content: "body",
      input: "",
      signal: signal(),
      policy: open,
    });
    return String(fetchMock.mock.calls.at(-1)![0]);
  }

  it("addresses a bucket by host name, or by path when its name has dots", async () => {
    expect(
      await urlFor(
        {
          action: "s3-get",
          bucket: "reports",
          region: "eu-central-1",
        },
        "a b.txt",
      ),
    ).toBe("https://reports.s3.eu-central-1.amazonaws.com/a%20b.txt");
    expect(
      await urlFor({
        action: "s3-get",
        bucket: "my.reports",
        region: "us-west-2",
      }),
    ).toBe("https://s3.us-west-2.amazonaws.com/my.reports/k");
  });

  it("calls Lambda in the region, and SQS at the queue's host", async () => {
    expect(
      await urlFor({
        action: "lambda-invoke",
        functionName: "arn:aws:lambda:eu-west-1:1:function:f",
      }),
    ).toBe(
      "https://lambda.us-east-1.amazonaws.com/2015-03-31/functions/arn%3Aaws%3Alambda%3Aeu-west-1%3A1%3Afunction%3Af/invocations",
    );
    expect(
      await urlFor({
        action: "sqs-send",
        queueUrl: "https://sqs.eu-west-1.amazonaws.com/123456789012/orders",
      }),
    ).toBe("https://sqs.eu-west-1.amazonaws.com/");
  });
});
