// The AWS node's S3 and SQS actions against the "aws" service in compose.test.yaml (moto, a stand-in
// for AWS), through the node's Endpoint setting.
//   docker compose -f compose.test.yaml up -d --wait
//   npm run test:live
// moto accepts any keys and doesn't check signatures; the unit tests check the signing.
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AwsConfig } from "#lib/common/types";
import { runAws } from "#lib/server/nodes/cloud/aws.ts";
import { AwsClient } from "aws4fetch";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

process.loadEnvFile("docker/test-services/secrets.env");

const ENDPOINT = "http://127.0.0.1:5005";
const open = { blockPrivate: false, allowedHosts: [] };
const runId = Date.now().toString(36);
const bucket = `tributary-live-${runId}`;
const queue = `tributary-live-${runId}`;

const client = new AwsClient({
  accessKeyId: process.env.SECRET_AWS_ACCESS_KEY_ID!,
  secretAccessKey: process.env.SECRET_AWS_SECRET_ACCESS_KEY!,
  region: "us-east-1",
});

/** Calls the service directly, to set up and check around the node. */
async function direct(
  service: "s3" | "sqs",
  path: string,
  init: {
    method?: string;
    body?: string;
    target?: string;
  } = {},
) {
  const response = await client.fetch(`${ENDPOINT}${path}`, {
    method: init.method ?? "GET",
    body: init.body,
    headers: init.target ? { "content-type": "application/x-amz-json-1.0", "x-amz-target": init.target } : {},
    aws: { service, region: "us-east-1" },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${path} answered ${response.status}: ${text}`);
  }

  return text;
}

const aws = (
  patch: Partial<AwsConfig>,
  key = "",
  content = "",
) =>
  runAws({
    config: { ...NODE_DEFAULTS.aws.config, endpoint: ENDPOINT, ...patch },
    key,
    content,
    input: "the input",
    signal: AbortSignal.timeout(30_000),
    policy: open,
  });

let queueUrl: string;

beforeAll(async () => {
  try {
    await fetch(`${ENDPOINT}/moto-api/`, { signal: AbortSignal.timeout(3000) });
  } catch {
    throw new Error(
      "The aws test service isn't running. Start it with: docker compose -f compose.test.yaml up -d --wait",
    );
  }

  await direct("s3", `/${bucket}`, { method: "PUT" });
  queueUrl = JSON.parse(
    await direct("sqs", "/", {
      method: "POST",
      target: "AmazonSQS.CreateQueue",
      body: JSON.stringify({ QueueName: queue }),
    }),
  ).QueueUrl;
});

describe("AWS node against moto", () => {
  it("writes and reads a binary file as base64, byte for byte", async () => {
    const bytes = Buffer.from(Array.from({ length: 1024 }, (_, index) => index % 256)).toString("base64");

    await aws(
      {
        action: "s3-put",
        encoding: "base64",
        bucket,
      },
      "pictures/dot.png",
      bytes,
    );
    const read = await aws(
      {
        action: "s3-get",
        encoding: "base64",
        bucket,
      },
      "pictures/dot.png",
    );

    expect(read.text).toBe(bytes);
    expect(read.meta).toMatchObject({
      bytes: 1024,
      contentType: "image/png",
    });
    await expect(
      aws(
        {
          action: "s3-get",
          bucket,
        },
        "pictures/dot.png",
      ),
    ).rejects.toThrow("Choose Base64");
  });

  it("writes, reads and lists S3 files", async () => {
    const csv = "name,plan\nAda,pro\n";

    expect(
      (
        await aws(
          {
            action: "s3-put",
            bucket,
          },
          "reports/2026/june.csv",
          csv,
        )
      ).text,
    ).toBe("the input");
    await aws(
      {
        action: "s3-put",
        bucket,
      },
      "reports/summary.json",
      '{"customers": 1}',
    );
    await aws(
      {
        action: "s3-put",
        bucket,
      },
      "reports/2026/q2/notes.txt",
      "Notes with spaces & symbols",
    );

    expect(
      (
        await aws(
          {
            action: "s3-get",
            bucket,
          },
          "reports/2026/june.csv",
        )
      ).text,
    ).toBe(csv);
    const json = await aws(
      {
        action: "s3-get",
        bucket,
      },
      "reports/summary.json",
    );

    expect(json.meta.contentType).toBe("application/json");

    const top = JSON.parse(
      (
        await aws(
          {
            action: "s3-list",
            bucket,
          },
          "reports",
        )
      ).text,
    );

    expect(top.map((item: { name: string; type: string }) => `${item.type}:${item.name}`)).toEqual([
      "folder:2026/",
      "file:summary.json",
    ]);

    const year = JSON.parse(
      (
        await aws(
          {
            action: "s3-list",
            bucket,
          },
          "reports/2026/",
        )
      ).text,
    );

    expect(year).toEqual([
      { name: "june.csv", type: "file", size: csv.length, modified: expect.any(String) },
      { name: "q2/", type: "folder", size: null, modified: null },
    ]);
  });

  it("explains a missing file and a missing bucket", async () => {
    await expect(
      aws(
        {
          action: "s3-get",
          bucket,
        },
        "nope.txt",
      ),
    ).rejects.toThrow(/AWS answered 404: NoSuchKey/);
    await expect(
      aws(
        {
          action: "s3-get",
          bucket: `${bucket}-gone`,
        },
        "a.txt",
      ),
    ).rejects.toThrow(/NoSuchBucket/);
  });

  it("sends an SQS message", async () => {
    const result = await aws(
      {
        action: "sqs-send",
        queueUrl,
      },
      "",
      '{"order": 42}',
    );

    expect(result.meta.messageId).toEqual(expect.any(String));

    const received = JSON.parse(
      await direct("sqs", "/", {
        method: "POST",
        target: "AmazonSQS.ReceiveMessage",
        body: JSON.stringify({
          QueueUrl: queueUrl,
          MaxNumberOfMessages: 1,
        }),
      }),
    );

    expect(received.Messages[0]).toMatchObject({
      MessageId: result.meta.messageId,
      Body: '{"order": 42}',
    });
  });

  it("explains a queue that doesn't exist", async () => {
    await expect(
      aws(
        {
          action: "sqs-send",
          queueUrl: `${queueUrl}-gone`,
        },
        "",
        "m",
      ),
    ).rejects.toThrow(/AWS answered 400: .*QueueDoesNotExist/);
  });
});
