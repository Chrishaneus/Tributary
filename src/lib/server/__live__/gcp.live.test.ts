// The Google Cloud node's Cloud Storage actions against the "gcs" service in compose.test.yaml
// (fake-gcs-server), through the node's Endpoint setting. The service account's sign-in goes to a small
// token server here, which the key's token_uri names.
//   docker compose -f compose.test.yaml up -d --wait
//   npm run test:live
import { generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { GcpConfig } from "#lib/common/types";
import { runGcp } from "#lib/server/nodes/cloud/gcp.ts";

const ENDPOINT = "http://127.0.0.1:4443";
const open = { blockPrivate: false, allowedHosts: [] };
const bucket = `tributary-live-${Date.now().toString(36)}`;

let tokens: Server;

beforeAll(async () => {
  try {
    await fetch(`${ENDPOINT}/storage/v1/b`, { signal: AbortSignal.timeout(3000) });
  } catch {
    throw new Error(
      "The gcs test service isn't running. Start it with: docker compose -f compose.test.yaml up -d --wait",
    );
  }

  tokens = createServer((_request, response) =>
    response
      .writeHead(200, { "content-type": "application/json" })
      .end('{"access_token": "live-token", "expires_in": 3600}'),
  );
  await new Promise<void>((resolve) => tokens.listen(0, "127.0.0.1", resolve));
  process.env.SECRET_GCP_LIVE = JSON.stringify({
    type: "service_account",
    project_id: "tributary-live",
    client_email: "live@tributary-live.iam.gserviceaccount.com",
    private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
      type: "pkcs8",
      format: "pem",
    }),
    token_uri: `http://127.0.0.1:${(tokens.address() as AddressInfo).port}/token`,
  });
  const made = await fetch(`${ENDPOINT}/storage/v1/b`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: bucket }),
  });

  expect(made.ok, await made.text()).toBe(true);
});

afterAll(() => {
  tokens?.close();
  delete process.env.SECRET_GCP_LIVE;
});

const gcp = (
  patch: Partial<GcpConfig>,
  object: string,
  content = "",
) =>
  runGcp({
    config: { ...NODE_DEFAULTS.gcp.config, endpoint: ENDPOINT, keySecret: "GCP_LIVE", bucket, ...patch },
    filled: { object, content, url: "" },
    input: "the input",
    signal: AbortSignal.timeout(30_000),
    policy: open,
  });

describe("Google Cloud node against fake-gcs-server", () => {
  it("writes and reads a binary file as base64, byte for byte", async () => {
    const bytes = Buffer.from(Array.from({ length: 1024 }, (_, index) => index % 256)).toString("base64");

    await gcp(
      {
        action: "gcs-put",
        encoding: "base64",
      },
      "pictures/dot.png",
      bytes,
    );
    const read = await gcp(
      {
        action: "gcs-get",
        encoding: "base64",
      },
      "pictures/dot.png",
    );

    expect(read.text).toBe(bytes);
    expect(read.meta).toMatchObject({
      bytes: 1024,
      contentType: "image/png",
    });
    await expect(gcp({ action: "gcs-get" }, "pictures/dot.png")).rejects.toThrow("Choose Base64");
  });

  it("writes, reads and lists Cloud Storage files", async () => {
    const csv = "name,plan\nAda,pro\n";

    expect((await gcp({ action: "gcs-put" }, "reports/2026/june.csv", csv)).text).toBe("the input");
    await gcp({ action: "gcs-put" }, "reports/summary.json", '{"customers": 1}');
    await gcp({ action: "gcs-put" }, "reports/2026/q2/notes & more.txt", "Notes");

    expect((await gcp({ action: "gcs-get" }, "reports/2026/june.csv")).text).toBe(csv);
    expect((await gcp({ action: "gcs-get" }, "reports/2026/q2/notes & more.txt")).text).toBe("Notes");
    expect((await gcp({ action: "gcs-get" }, "reports/summary.json")).meta.contentType).toMatch(/application\/json/);

    const top = JSON.parse((await gcp({ action: "gcs-list" }, "reports")).text);

    expect(top.map((item: { name: string; type: string }) => `${item.type}:${item.name}`)).toEqual([
      "folder:2026/",
      "file:summary.json",
    ]);

    const year = JSON.parse((await gcp({ action: "gcs-list" }, "reports/2026/")).text);

    expect(year).toEqual([
      { name: "june.csv", type: "file", size: csv.length, modified: expect.any(String) },
      { name: "q2/", type: "folder", size: null, modified: null },
    ]);
  });

  it("explains a missing file", async () => {
    await expect(gcp({ action: "gcs-get" }, "nope.txt")).rejects.toThrow(/Google Cloud answered 404/);
  });
});
