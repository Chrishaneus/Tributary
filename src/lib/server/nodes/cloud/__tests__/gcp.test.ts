import { createVerify, generateKeyPairSync } from "node:crypto";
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
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { GcpConfig } from "#lib/common/types";
import { runGcp } from "#lib/server/nodes/cloud/gcp.ts";
import { clearGoogleTokens, parseServiceAccountKey } from "#lib/server/nodes/cloud/google-auth.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => AbortSignal.timeout(10_000);
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

let seen: Seen[] = [];
let tokenRequests: Record<string, unknown>[] = [];

/** What the fake API answers next (the token address always answers). */
let reply: {
  status: number;
  headers?: Record<string, string>;
  body: string;
} = { status: 200, body: "{}" };

let server: Server;
let base: string;

/** Checks the JWT's signature with the key's public half, and returns its claims. */
function verifiedClaims(assertion: string): Record<string, unknown> {
  const [header, claims, signature] = assertion.split(".");
  const ok = createVerify("RSA-SHA256")
    .update(`${header}.${claims}`)
    .verify(publicKey, Buffer.from(signature, "base64url"));
  if (!ok) {
    throw new Error("bad signature");
  }

  return JSON.parse(Buffer.from(claims, "base64url").toString());
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }

    const body = Buffer.concat(chunks).toString();
    if (request.url === "/token") {
      const form = new URLSearchParams(body);
      try {
        const claims = verifiedClaims(form.get("assertion")!);

        tokenRequests.push({
          grant: form.get("grant_type"),
          ...claims,
        });
        const token = claims.scope ? { access_token: "access-token-1", expires_in: 3599 } : { id_token: "id-token-1" };

        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(token));
      } catch {
        response.writeHead(400).end(
          JSON.stringify({
            error: "invalid_grant",
            error_description: "Invalid JWT Signature.",
          }),
        );
      }

      return;
    }

    seen.push({
      method: request.method!,
      url: request.url!,
      headers: request.headers,
      body,
    });
    response
      .writeHead(reply.status, {
        "content-type": "application/json",
        ...reply.headers,
      })
      .end(reply.body);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SECRET_GCP_SERVICE_ACCOUNT = JSON.stringify({
    type: "service_account",
    project_id: "tributary-test",
    private_key_id: "key-1",
    private_key: privateKey.export({
      type: "pkcs8",
      format: "pem",
    }),
    client_email: "runner@tributary-test.iam.gserviceaccount.com",
    token_uri: `${base}/token`,
  });
});

afterAll(() => {
  server.close();
  delete process.env.SECRET_GCP_SERVICE_ACCOUNT;
});
afterEach(() => {
  seen = [];
  tokenRequests = [];
  reply = { status: 200, body: "{}" };
  clearGoogleTokens();
});

const config = (patch: Partial<GcpConfig>): GcpConfig => ({ ...NODE_DEFAULTS.gcp.config, endpoint: base, ...patch });
const run = (
  patch: Partial<GcpConfig>,
  filled: Partial<{
    object: string;
    content: string;
    url: string;
  }> = {},
) =>
  runGcp({
    config: config(patch),
    filled: { object: "", content: "", url: "", ...filled },
    input: "the input",
    signal: signal(),
    policy: open,
  });

describe("Google Cloud sign-in", () => {
  it("signs a JWT with the key, for the cloud-platform scope, and reuses the token", async () => {
    reply = { status: 200, body: "a,b\n" };
    await run(
      {
        action: "gcs-get",
        bucket: "reports",
      },
      { object: "a.csv" },
    );
    await run(
      {
        action: "gcs-get",
        bucket: "reports",
      },
      { object: "b.csv" },
    );
    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0]).toMatchObject({
      grant: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      iss: "runner@tributary-test.iam.gserviceaccount.com",
      aud: `${base}/token`,
      scope: "https://www.googleapis.com/auth/cloud-platform",
    });
    expect(seen.map((request) => request.headers.authorization)).toEqual([
      "Bearer access-token-1",
      "Bearer access-token-1",
    ]);
  });

  it("accepts the key in base64, and explains a value that isn't a key", () => {
    const json = process.env.SECRET_GCP_SERVICE_ACCOUNT!;

    expect(parseServiceAccountKey(Buffer.from(json).toString("base64"), "K").client_email).toContain("runner@");
    expect(() => parseServiceAccountKey('{"type": "authorized_user"}', "K")).toThrow(
      "SECRET_K isn't a service account key",
    );

    const error = (() => {
      try {
        parseServiceAccountKey("not-a-key-at-all-secret-ish", "K");
      } catch (error) {
        return (error as Error).message;
      }
    })();

    expect(error).toBe("SECRET_K isn't a service account's JSON key (or that key in base64).");
  });

  it("explains a refused sign-in", async () => {
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
      type: "pkcs8",
      format: "pem",
    });

    const key = JSON.parse(process.env.SECRET_GCP_SERVICE_ACCOUNT!);

    process.env.SECRET_GCP_OTHER = JSON.stringify({
      ...key,
      private_key: other,
    });
    await expect(
      run(
        {
          action: "gcs-get",
          bucket: "b",
          keySecret: "GCP_OTHER",
        },
        { object: "a" },
      ),
    ).rejects.toThrow("Google refused the service account's sign-in (400): Invalid JWT Signature.");
    delete process.env.SECRET_GCP_OTHER;
  });
});

describe("Google Cloud node, Cloud Storage", () => {
  it("reads an object as text", async () => {
    reply = { status: 200, headers: { "content-type": "text/csv" }, body: "a,b\n1,2\n" };
    const result = await run(
      {
        action: "gcs-get",
        bucket: "reports",
      },
      { object: "2026/day one.csv" },
    );

    expect(result).toEqual({
      text: "a,b\n1,2\n",
      meta: { bucket: "reports", object: "2026/day one.csv", bytes: 8, contentType: "text/csv" },
    });
    expect(seen[0].url).toBe("/storage/v1/b/reports/o/2026%2Fday%20one.csv?alt=media");
  });

  it("writes an object, marks JSON as JSON, and passes the input on", async () => {
    reply = { status: 200, body: '{"generation": "17"}' };
    const result = await run(
      {
        action: "gcs-put",
        bucket: "reports",
      },
      {
        object: "out/a.json",
        content: '{"n":1}',
      },
    );

    expect(result).toEqual({
      text: "the input",
      meta: { bucket: "reports", object: "out/a.json", bytes: 7, generation: "17" },
    });
    expect(seen[0]).toMatchObject({
      method: "POST",
      url: "/upload/storage/v1/b/reports/o?uploadType=media&name=out%2Fa.json",
      body: '{"n":1}',
    });
    expect(seen[0].headers["content-type"]).toBe("application/json");
  });

  it("lists one folder, with its subfolders", async () => {
    reply = {
      status: 200,
      body: JSON.stringify({
        prefixes: ["2026/june/"],
        items: [
          { name: "2026/", size: "0", updated: "2026-01-01T00:00:00Z" },
          { name: "2026/b.csv", size: "12", updated: "2026-06-02T10:00:00Z" },
          { name: "2026/a.csv", size: "8", updated: "2026-06-01T10:00:00Z" },
        ],
      }),
    };
    const result = await run(
      {
        action: "gcs-list",
        bucket: "reports",
      },
      { object: "2026" },
    );

    expect(JSON.parse(result.text)).toEqual([
      { name: "a.csv", type: "file", size: 8, modified: "2026-06-01T10:00:00Z" },
      { name: "b.csv", type: "file", size: 12, modified: "2026-06-02T10:00:00Z" },
      { name: "june/", type: "folder", size: null, modified: null },
    ]);
    expect(result.meta).toMatchObject({
      prefix: "2026/",
      entries: 3,
      truncated: false,
    });
    expect(seen[0].url).toBe("/storage/v1/b/reports/o?prefix=2026%2F&delimiter=%2F&maxResults=1000");
  });

  it("shows Google's error message, never the token, with a hint", async () => {
    reply = {
      status: 403,
      body: JSON.stringify({
        error: { code: 403, status: "PERMISSION_DENIED", message: "Bearer access-token-1 may not read reports" },
      }),
    };
    await expect(
      run(
        {
          action: "gcs-get",
          bucket: "reports",
        },
        { object: "a" },
      ),
    ).rejects.toThrow(
      "Google Cloud answered 403: PERMISSION_DENIED: Bearer [the token] may not read reports. Check that the service account has a role allowing this, on this resource.",
    );
  });
});

describe("Google Cloud node, Cloud Run and Pub/Sub", () => {
  it("calls a service with an ID token for its address", async () => {
    reply = { status: 200, headers: { "content-type": "application/json" }, body: '{"done": true}' };
    const result = await run(
      { action: "run-call" },
      {
        url: `${base}/reports?day=1`,
        content: '{"day": 1}',
      },
    );

    expect(result.text).toBe('{"done": true}');
    expect(tokenRequests[0]).toMatchObject({ target_audience: base });
    expect(tokenRequests[0]).not.toHaveProperty("scope");
    expect(seen[0]).toMatchObject({
      method: "POST",
      url: "/reports?day=1",
      body: '{"day": 1}',
    });
    expect(seen[0].headers.authorization).toBe("Bearer id-token-1");
  });

  it("refuses a plain http:// service on Google", async () => {
    await expect(
      runGcp({
        config: { ...NODE_DEFAULTS.gcp.config, action: "run-call" },
        filled: { object: "", content: "", url: "http://example.com/" },
        input: "",
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow("must start with https://");
  });

  it("publishes to a topic in the key's project, as base64", async () => {
    reply = { status: 200, body: '{"messageIds": ["m-1"]}' };
    const result = await run(
      {
        action: "pubsub-publish",
        topic: "orders",
      },
      { content: "order 42" },
    );

    expect(result).toEqual({
      text: "the input",
      meta: { topic: "projects/tributary-test/topics/orders", messageId: "m-1" },
    });
    expect(seen[0].url).toBe("/v1/projects/tributary-test/topics/orders:publish");
    expect(JSON.parse(seen[0].body)).toEqual({ messages: [{ data: Buffer.from("order 42").toString("base64") }] });
  });

  it("takes a full topic path as it is", async () => {
    reply = { status: 200, body: '{"messageIds": ["m-2"]}' };
    await run(
      {
        action: "pubsub-publish",
        topic: "projects/other-project/topics/t",
      },
      { content: "x" },
    );
    expect(seen[0].url).toBe("/v1/projects/other-project/topics/t:publish");
  });
});
