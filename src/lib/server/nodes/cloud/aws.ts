import type { TextResult } from "#lib/server/engine/types.ts";
import { AwsV4Signer } from "aws4fetch";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import {
  checkSize,
  contentTypeFor,
  folderPrefix,
  isJson,
  MAX_LIST,
  readLimited,
  secretValue as secret,
  sortEntries,
  type ListEntry,
} from "#lib/server/nodes/cloud/common.ts";
import type { AwsConfig } from "#lib/common/types.ts";

/** One signed call to an AWS service. */
interface Call {
  service: "s3" | "lambda" | "sqs";
  method: "GET" | "PUT" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

/** The address of a service: the endpoint setting when set (any S3-compatible service), else AWS's. */
function serviceUrl(c: AwsConfig, service: "s3" | "lambda" | "sqs"): string {
  const custom = c.endpoint.trim().replace(/\/+$/, "");
  if (custom) return custom;
  return `https://${service}.${c.region.trim()}.amazonaws.com`;
}

/** Encodes an S3 key for a URL path, keeping its slashes. */
const encodeKey = (key: string) =>
  key
    .split("/")
    .map((part) =>
      encodeURIComponent(part).replace(
        /[!'()*]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/");

/**
 * The URL of a bucket, with `path` after it. AWS's own S3 is addressed by bucket host name; a bucket
 * name with dots, or another endpoint, by path, which also works there.
 */
function bucketUrl(c: AwsConfig, path: string): string {
  const bucket = c.bucket.trim();
  if (!c.endpoint.trim() && !bucket.includes(".")) {
    return `https://${bucket}.s3.${c.region.trim()}.amazonaws.com/${path}`;
  }
  return `${serviceUrl(c, "s3")}/${encodeURIComponent(bucket)}/${path}`;
}

/** The message in an AWS error reply (XML or JSON), without the rest of it. */
function errorMessage(body: string): string {
  const xml = (tag: string) => body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  if (xml("Code") || xml("Message")) return [xml("Code"), xml("Message")].filter(Boolean).join(": ");

  try {
    const data = JSON.parse(body) as Record<string, unknown>;
    const code = String(data.__type ?? data.code ?? data.Type ?? data.errorType ?? "")
      .split("#")
      .pop();
    const message = data.message ?? data.Message ?? data.errorMessage;
    if (code || message) return [code, message].filter(Boolean).join(": ");
  } catch {
    // Not JSON.
  }

  return body.slice(0, 200);
}

function hint(status: number, message: string): string {
  if (status === 403 || /AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch|UnrecognizedClient/.test(message)) {
    return " Check the access key secrets, and that the key is allowed to do this.";
  }

  if (/PermanentRedirect|AuthorizationHeaderMalformed/.test(message)) {
    return " Check the region: the bucket is in another.";
  }

  return "";
}

async function send({
  config,
  call,
  signal,
  policy,
}: {
  config: AwsConfig;
  call: Call;
  signal: AbortSignal;
  policy: NetPolicy;
}): Promise<Response> {
  const sessionToken = config.sessionTokenSecret.trim() ? secret(config.sessionTokenSecret) : undefined;
  const signer = new AwsV4Signer({
    method: call.method,
    url: call.url,
    headers: call.headers ?? {},
    body: call.body,
    accessKeyId: secret(config.accessKeySecret),
    secretAccessKey: secret(config.secretKeySecret),
    sessionToken,
    service: call.service,
    region: config.region.trim(),
  });

  const signed = await signer.sign();
  const response = await guardedFetch(
    signed.url.toString(),
    { method: call.method, headers: Object.fromEntries(signed.headers), body: call.body, signal },
    policy,
  );
  if (!response.ok) {
    const message = errorMessage(await response.text());
    throw new Error(
      `AWS answered ${response.status}: ${message}.${hint(response.status, message)}`.replace(/\.\./g, "."),
    );
  }

  return response;
}

/** The text of every <tag> in a block of XML, with entities decoded. */
function xmlValues(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map(([, value]) => decodeXml(value));
}

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

/** One AWS node's run: its settings, with `key` and `content` filled in. */
interface AwsRun {
  c: AwsConfig;
  key: string;
  content: string;
  input: string;
  signal: AbortSignal;
  policy: NetPolicy;
}

async function getObject(run: AwsRun): Promise<TextResult> {
  const { c, key, signal, policy } = run;
  const response = await send({
    config: c,
    call: { service: "s3", method: "GET", url: bucketUrl(c, encodeKey(key)) },
    signal,
    policy,
  });
  const text = await readLimited(response, `s3://${c.bucket}/${key}`);
  return {
    text,
    meta: {
      bucket: c.bucket,
      key,
      bytes: Buffer.byteLength(text),
      contentType: response.headers.get("content-type"),
    },
  };
}

async function putObject(run: AwsRun): Promise<TextResult> {
  const { c, key, content, input, signal, policy } = run;
  const bytes = checkSize(content);
  const response = await send({
    config: c,
    call: {
      service: "s3",
      method: "PUT",
      url: bucketUrl(c, encodeKey(key)),
      headers: { "content-type": contentTypeFor(content) },
      body: content,
    },
    signal,
    policy,
  });

  // Like the File node, writing passes the input on.
  return {
    text: input,
    meta: { bucket: c.bucket, key, bytes, etag: response.headers.get("etag")?.replace(/"/g, "") },
  };
}

/** Lists one "folder": objects directly under the prefix, and the folders below it. */
async function listObjects(run: AwsRun): Promise<TextResult> {
  const { c, key, signal, policy } = run;
  const prefix = folderPrefix(key);
  const params = new URLSearchParams({ "list-type": "2", delimiter: "/", "max-keys": String(MAX_LIST), prefix });
  const response = await send({
    config: c,
    call: { service: "s3", method: "GET", url: bucketUrl(c, `?${params}`) },
    signal,
    policy,
  });
  const xml = await response.text();
  const folders = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)].map(([, block]): ListEntry => ({
    name: xmlValues(block, "Prefix")[0].slice(prefix.length),
    type: "folder",
    size: null,
    modified: null,
  }));

  const files = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)]
    .map(([, block]): ListEntry => ({
      name: xmlValues(block, "Key")[0].slice(prefix.length),
      type: "file",
      size: Number(xmlValues(block, "Size")[0]),
      modified: xmlValues(block, "LastModified")[0],
    }))
    .filter((f) => f.name !== "");

  const items = sortEntries([...folders, ...files]);
  const truncated = xmlValues(xml, "IsTruncated")[0] === "true";
  return {
    text: JSON.stringify(items, null, 2),
    meta: { bucket: c.bucket, prefix, entries: items.length, truncated },
  };
}

async function invokeLambda(run: AwsRun): Promise<TextResult> {
  const { c, content, signal, policy } = run;
  // The event must be JSON; plain text is sent as a JSON string.
  const event = isJson(content) ? content : JSON.stringify(content);
  const name = encodeURIComponent(c.functionName.trim());
  const response = await send({
    config: c,
    call: {
      service: "lambda",
      method: "POST",
      url: `${serviceUrl(c, "lambda")}/2015-03-31/functions/${name}/invocations`,
      headers: { "content-type": "application/json" },
      body: event,
    },
    signal,
    policy,
  });

  const result = await readLimited(response, "The function's result");
  // A function that throws still answers 200, with the error as its result.
  if (response.headers.get("x-amz-function-error")) {
    throw new Error(`The function failed: ${errorMessage(result)}`);
  }

  return {
    text: result,
    meta: { functionName: c.functionName, version: response.headers.get("x-amz-executed-version") },
  };
}

async function sendToQueue(run: AwsRun): Promise<TextResult> {
  const { c, content, input, signal, policy } = run;
  if (!content) throw new Error("The message is empty.");

  const queueUrl = c.queueUrl.trim();
  const response = await send({
    config: c,
    call: {
      service: "sqs",
      method: "POST",
      // With an endpoint set, the call goes there; else to the queue's own host.
      url: c.endpoint.trim() ? `${serviceUrl(c, "sqs")}/` : `${new URL(queueUrl).origin}/`,
      headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": "AmazonSQS.SendMessage" },
      body: JSON.stringify({ QueueUrl: queueUrl, MessageBody: content }),
    },
    signal,
    policy,
  });

  const data = (await response.json()) as { MessageId?: string };
  // Like the chat nodes, sending passes the input on.
  return { text: input, meta: { queueUrl, messageId: data.MessageId } };
}

/** Runs an AWS node. `key` and `content` arrive with their placeholders filled in. */
export async function runAws({
  config,
  key,
  content,
  input,
  signal,
  policy,
}: {
  config: AwsConfig;
  key: string;
  content: string;
  input: string;
  signal: AbortSignal;
  policy: NetPolicy;
}): Promise<TextResult> {
  const run: AwsRun = { c: config, key, content, input, signal, policy };
  switch (config.action) {
    case "s3-get":
      return getObject(run);
    case "s3-put":
      return putObject(run);
    case "s3-list":
      return listObjects(run);
    case "lambda-invoke":
      return invokeLambda(run);
    case "sqs-send":
      return sendToQueue(run);
  }
}
