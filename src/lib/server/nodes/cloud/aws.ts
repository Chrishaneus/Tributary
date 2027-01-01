import { jsonFields, readText } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { AwsV4Signer } from "aws4fetch";
import { guardedFetch, type NetworkPolicy, type RequestBody } from "#lib/server/security";
import {
  fileToWrite,
  folderPrefix,
  isJson,
  MAX_LIST,
  readFileReply,
  readLimited,
  secretValue as secret,
  sortEntries,
} from "#lib/server/nodes/cloud/common.ts";
import type { ListEntry } from "#lib/server/nodes/cloud/types.ts";
import type { AwsConfig } from "#lib/common/types";

/** One signed call to an AWS service. */
interface Call {
  service: "s3" | "lambda" | "sqs";
  method: "GET" | "PUT" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: RequestBody;
}

/** The address of a service: the endpoint setting when set (any S3-compatible service), else AWS's. */
function serviceUrl(
  config: AwsConfig,
  service: "s3" | "lambda" | "sqs",
): string {
  const custom = config.endpoint.trim().replace(/\/+$/, "");
  if (custom) {
    return custom;
  }

  return `https://${service}.${config.region.trim()}.amazonaws.com`;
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
function bucketUrl(
  config: AwsConfig,
  path: string,
): string {
  const bucket = config.bucket.trim();
  if (!config.endpoint.trim() && !bucket.includes(".")) {
    return `https://${bucket}.s3.${config.region.trim()}.amazonaws.com/${path}`;
  }

  return `${serviceUrl(config, "s3")}/${encodeURIComponent(bucket)}/${path}`;
}

/** The message in an AWS error reply (XML or JSON), without the rest of it. */
function errorMessage(body: string): string {
  const xml = (tag: string) => body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  if (xml("Code") || xml("Message")) {
    return [xml("Code"), xml("Message")].filter(Boolean).join(": ");
  }

  const data = jsonFields(body);
  const code = String(data.__type ?? data.code ?? data.Type ?? data.errorType ?? "")
    .split("#")
    .pop();
  const message = data.message ?? data.Message ?? data.errorMessage;

  return [code, message].filter(Boolean).join(": ") || body.slice(0, 200);
}

function hint(
  status: number,
  message: string,
): string {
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
  policy: NetworkPolicy;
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
    {
      method: call.method,
      headers: Object.fromEntries(signed.headers),
      body: call.body,
      signal,
    },
    policy,
  );
  if (!response.ok) {
    const message = errorMessage(await readText(response));
    throw new Error(
      `AWS answered ${response.status}: ${message}.${hint(response.status, message)}`.replace(/\.\./g, "."),
    );
  }

  return response;
}

/** The text of every <tag> in a block of XML, with entities decoded. */
function xmlValues(
  xml: string,
  tag: string,
): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map(([, value]) => decodeXml(value));
}

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");

/** One AWS node's run: its settings, with `key` and `content` filled in. */
interface AwsRun {
  config: AwsConfig;
  key: string;
  content: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

async function getObject(run: AwsRun): Promise<TextResult> {
  const { config, key, signal, policy } = run;
  const response = await send({
    config,
    call: { service: "s3", method: "GET", url: bucketUrl(config, encodeKey(key)) },
    signal,
    policy,
  });
  const { text, bytes } = await readFileReply(response, config.encoding, `s3://${config.bucket}/${key}`);

  return {
    text,
    meta: {
      bucket: config.bucket,
      key,
      bytes,
      contentType: response.headers.get("content-type"),
    },
  };
}

async function putObject(run: AwsRun): Promise<TextResult> {
  const { config, key, content, input, signal, policy } = run;
  const { body, contentType } = fileToWrite(content, config.encoding, key);
  const response = await send({
    config,
    call: {
      service: "s3",
      method: "PUT",
      url: bucketUrl(config, encodeKey(key)),
      headers: { "content-type": contentType },
      body,
    },
    signal,
    policy,
  });

  // Like the File node, writing passes the input on.
  return {
    text: input,
    meta: { bucket: config.bucket, key, bytes: body.byteLength, etag: response.headers.get("etag")?.replace(/"/g, "") },
  };
}

/** Lists one "folder": objects directly under the prefix, and the folders below it. */
async function listObjects(run: AwsRun): Promise<TextResult> {
  const { config, key, signal, policy } = run;
  const prefix = folderPrefix(key);
  const params = new URLSearchParams({
    "list-type": "2",
    delimiter: "/",
    "max-keys": String(MAX_LIST),
    prefix,
  });
  const response = await send({
    config,
    call: { service: "s3", method: "GET", url: bucketUrl(config, `?${params}`) },
    signal,
    policy,
  });
  const xml = await readText(response);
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
    .filter((file) => file.name !== "");

  const items = sortEntries([...folders, ...files]);
  const truncated = xmlValues(xml, "IsTruncated")[0] === "true";

  return {
    text: JSON.stringify(items, null, 2),
    meta: { bucket: config.bucket, prefix, entries: items.length, truncated },
  };
}

async function invokeLambda(run: AwsRun): Promise<TextResult> {
  const { config, content, signal, policy } = run;
  // The event must be JSON; plain text is sent as a JSON string.
  const event = isJson(content) ? content : JSON.stringify(content);
  const name = encodeURIComponent(config.functionName.trim());
  const response = await send({
    config,
    call: {
      service: "lambda",
      method: "POST",
      url: `${serviceUrl(config, "lambda")}/2015-03-31/functions/${name}/invocations`,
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
    meta: { functionName: config.functionName, version: response.headers.get("x-amz-executed-version") },
  };
}

async function sendToQueue(run: AwsRun): Promise<TextResult> {
  const { config, content, input, signal, policy } = run;
  if (!content) {
    throw new Error("The message is empty.");
  }

  const queueUrl = config.queueUrl.trim();
  const response = await send({
    config,
    call: {
      service: "sqs",
      method: "POST",
      // With an endpoint set, the call goes there; else to the queue's own host.
      url: config.endpoint.trim() ? `${serviceUrl(config, "sqs")}/` : `${new URL(queueUrl).origin}/`,
      headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": "AmazonSQS.SendMessage" },
      body: JSON.stringify({
        QueueUrl: queueUrl,
        MessageBody: content,
      }),
    },
    signal,
    policy,
  });

  const data = JSON.parse(await readText(response)) as { MessageId?: string };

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
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const run: AwsRun = { config, key, content, input, signal, policy };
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
