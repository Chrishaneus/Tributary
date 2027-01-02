// The Azure node's Blob Storage actions against the "azurite" service in compose.test.yaml, Microsoft's
// emulator, which checks SharedKey signatures as Azure does.
//   docker compose -f compose.test.yaml up -d --wait
//   npm run test:live
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AzureConfig } from "#lib/common/types";
import {
  parseConnectionString,
  runAzure,
  sharedKeyAuthorization,
} from "#lib/server/nodes/cloud/azure.ts";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

process.loadEnvFile("docker/test-services/secrets.env");

const open = { blockPrivate: false, allowedHosts: [] };
const container = `tributary-live-${Date.now().toString(36)}`;
const storage = parseConnectionString(process.env.SECRET_AZURE_STORAGE_CONNECTION_STRING!);

const azure = (
  patch: Partial<AzureConfig>,
  blob: string,
  content = "",
) =>
  runAzure({
    config: { ...NODE_DEFAULTS.azure.config, container, ...patch },
    filled: { blob, content, url: "" },
    input: "the input",
    signal: AbortSignal.timeout(30_000),
    policy: open,
  });

beforeAll(async () => {
  const url = new URL(`${storage.BlobEndpoint}/${container}?restype=container`);
  const headers = { "x-ms-date": new Date().toUTCString(), "x-ms-version": "2021-12-02" };
  let response: Response;
  try {
    response = await fetch(url, {
      method: "PUT",
      headers: {
        ...headers,
        authorization: sharedKeyAuthorization({
          account: { name: storage.AccountName, key: storage.AccountKey },
          method: "PUT",
          url,
          headers,
        }),
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error("Azurite isn't running. Start it with: docker compose -f compose.test.yaml up -d --wait");
  }

  expect(response.status, await response.text()).toBe(201);
});

describe("Azure node against Azurite", () => {
  it("writes and reads a binary file as base64, byte for byte", async () => {
    const bytes = Buffer.from(Array.from({ length: 1024 }, (_, index) => index % 256)).toString("base64");

    await azure(
      {
        action: "blob-put",
        encoding: "base64",
      },
      "pictures/dot.png",
      bytes,
    );
    const read = await azure(
      {
        action: "blob-get",
        encoding: "base64",
      },
      "pictures/dot.png",
    );

    expect(read.text).toBe(bytes);
    expect(read.meta).toMatchObject({
      bytes: 1024,
      contentType: "image/png",
    });
    await expect(azure({ action: "blob-get" }, "pictures/dot.png")).rejects.toThrow("Choose Base64");
  });

  it("writes, reads and lists Blob Storage files", async () => {
    const csv = "name,plan\nAda,pro\n";

    expect((await azure({ action: "blob-put" }, "reports/2026/june.csv", csv)).text).toBe("the input");
    await azure({ action: "blob-put" }, "reports/summary.json", '{"customers": 1}');
    await azure({ action: "blob-put" }, "reports/2026/q2/notes & more.txt", "Notes, with ünïcödé");

    expect((await azure({ action: "blob-get" }, "reports/2026/june.csv")).text).toBe(csv);
    expect((await azure({ action: "blob-get" }, "reports/2026/q2/notes & more.txt")).text).toBe("Notes, with ünïcödé");
    expect((await azure({ action: "blob-get" }, "reports/summary.json")).meta.contentType).toBe("application/json");

    const top = JSON.parse((await azure({ action: "blob-list" }, "reports")).text);

    expect(top.map((item: { name: string; type: string }) => `${item.type}:${item.name}`)).toEqual([
      "folder:2026/",
      "file:summary.json",
    ]);

    const year = JSON.parse((await azure({ action: "blob-list" }, "reports/2026/")).text);

    expect(year).toEqual([
      { name: "june.csv", type: "file", size: csv.length, modified: expect.any(String) },
      { name: "q2/", type: "folder", size: null, modified: null },
    ]);
  });

  it("explains a missing file", async () => {
    await expect(azure({ action: "blob-get" }, "nope.txt")).rejects.toThrow(/Azure answered 404: BlobNotFound/);
  });

  it("is refused with the wrong key, so the signatures above were really checked", async () => {
    const wrongKey = Buffer.from("not the account key at all, really").toString("base64");

    process.env.SECRET_AZURE_WRONG = `AccountName=${storage.AccountName};AccountKey=${wrongKey};BlobEndpoint=${storage.BlobEndpoint}`;
    await expect(
      azure(
        {
          action: "blob-get",
          storageSecret: "AZURE_WRONG",
        },
        "reports/summary.json",
      ),
    ).rejects.toThrow(/Azure answered 403: AuthorizationFailure|AuthenticationFailed/);
    delete process.env.SECRET_AZURE_WRONG;
  });
});
