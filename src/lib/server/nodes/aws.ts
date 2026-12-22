import { AwsV4Signer } from "aws4fetch";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";
import type { AwsConfig } from "#lib/common/types.ts";

/** The largest object read or written, as for the File node. */
export const MAX_OBJECT_BYTES = 5 * 1024 * 1024;
/** Most objects listed at once. */
const MAX_LIST = 1000;

type Result = { text: string; meta: Record<string, unknown> };

/** One signed call to an AWS service. */
interface Call {
  service: "s3" | "lambda" | "sqs";
  method: "GET" | "PUT" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

const secret = (name: string) => fillSecrets(`{{secret.${name.trim()}}}`);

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
      encodeURIComponent(part).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`),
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
  if (/PermanentRedirect|AuthorizationHeaderMalformed/.test(message))
    return " Check the region: the bucket is in another.";
  return "";
}

async function send(c: AwsConfig, call: Call, signal: AbortSignal, policy: NetPolicy): Promise<Response> {
  const sessionToken = c.sessionTokenSecret.trim() ? secret(c.sessionTokenSecret) : undefined;
  const signer = new AwsV4Signer({
    method: call.method,
    url: call.url,
    headers: call.headers ?? {},
    body: call.body,
    accessKeyId: secret(c.accessKeySecret),
    secretAccessKey: secret(c.secretKeySecret),
    sessionToken,
    service: call.service,
    region: c.region.trim(),
  });
  const signed = await signer.sign();
  const res = await guardedFetch(
    signed.url.toString(),
    { method: call.method, headers: Object.fromEntries(signed.headers), body: call.body, signal },
    policy,
  );
  if (!res.ok) {
    const message = errorMessage(await res.text());
    throw new Error(`AWS answered ${res.status}: ${message}.${hint(res.status, message)}`.replace(/\.\./g, "."));
  }
  return res;
}

/** Reads a reply up to the size limit. */
async function readLimited(res: Response, what: string): Promise<string> {
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > MAX_OBJECT_BYTES) throw new Error(`${what} is larger than 5 MB.`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_OBJECT_BYTES) throw new Error(`${what} is larger than 5 MB.`);
  if (bytes.includes(0)) throw new Error(`${what} isn't text (it looks like a binary file).`);
  return new TextDecoder().decode(bytes);
}

const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** The text of every <tag> in a block of XML, with entities decoded. */
function xmlValues(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => decodeXml(m[1]));
}
const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

/** Runs an AWS node. `key` and `content` arrive with their placeholders filled in. */
export async function runAws(
  c: AwsConfig,
  key: string,
  content: string,
  input: string,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<Result> {
  switch (c.action) {
    case "s3-get": {
      const res = await send(c, { service: "s3", method: "GET", url: bucketUrl(c, encodeKey(key)) }, signal, policy);
      const text = await readLimited(res, `s3://${c.bucket}/${key}`);
      return {
        text,
        meta: { bucket: c.bucket, key, bytes: Buffer.byteLength(text), contentType: res.headers.get("content-type") },
      };
    }
    case "s3-put": {
      const bytes = Buffer.byteLength(content);
      if (bytes > MAX_OBJECT_BYTES) throw new Error("The content is larger than 5 MB.");
      const contentType = isJson(content) ? "application/json" : "text/plain; charset=utf-8";
      const res = await send(
        c,
        {
          service: "s3",
          method: "PUT",
          url: bucketUrl(c, encodeKey(key)),
          headers: { "content-type": contentType },
          body: content,
        },
        signal,
        policy,
      );
      // Like the File node, writing passes the input on.
      return { text: input, meta: { bucket: c.bucket, key, bytes, etag: res.headers.get("etag")?.replace(/"/g, "") } };
    }
    case "s3-list": {
      // Lists one "folder": objects directly under the prefix, and the folders below it.
      const prefix = key && !key.endsWith("/") ? `${key}/` : key;
      const params = new URLSearchParams({ "list-type": "2", delimiter: "/", "max-keys": String(MAX_LIST), prefix });
      const res = await send(c, { service: "s3", method: "GET", url: bucketUrl(c, `?${params}`) }, signal, policy);
      const xml = await res.text();
      const folders = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)].map((m) => ({
        name: xmlValues(m[1], "Prefix")[0].slice(prefix.length),
        type: "folder",
        size: null,
        modified: null,
      }));
      const files = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)]
        .map((m) => ({
          name: xmlValues(m[1], "Key")[0].slice(prefix.length),
          type: "file",
          size: Number(xmlValues(m[1], "Size")[0]),
          modified: xmlValues(m[1], "LastModified")[0],
        }))
        .filter((f) => f.name !== "");
      const items = [...folders, ...files].sort((a, b) => a.name.localeCompare(b.name));
      const truncated = xmlValues(xml, "IsTruncated")[0] === "true";
      return {
        text: JSON.stringify(items, null, 2),
        meta: { bucket: c.bucket, prefix, entries: items.length, truncated },
      };
    }
    case "lambda-invoke": {
      // The event must be JSON; plain text is sent as a JSON string.
      const event = isJson(content) ? content : JSON.stringify(content);
      const name = encodeURIComponent(c.functionName.trim());
      const res = await send(
        c,
        {
          service: "lambda",
          method: "POST",
          url: `${serviceUrl(c, "lambda")}/2015-03-31/functions/${name}/invocations`,
          headers: { "content-type": "application/json" },
          body: event,
        },
        signal,
        policy,
      );
      const result = await readLimited(res, "The function's result");
      // A function that throws still answers 200, with the error as its result.
      if (res.headers.get("x-amz-function-error")) {
        throw new Error(`The function failed: ${errorMessage(result)}`);
      }
      return {
        text: result,
        meta: { functionName: c.functionName, version: res.headers.get("x-amz-executed-version") },
      };
    }
    case "sqs-send": {
      if (!content) throw new Error("The message is empty.");
      const queueUrl = c.queueUrl.trim();
      const res = await send(
        c,
        {
          service: "sqs",
          method: "POST",
          // With an endpoint set, the call goes there; else to the queue's own host.
          url: c.endpoint.trim() ? `${serviceUrl(c, "sqs")}/` : `${new URL(queueUrl).origin}/`,
          headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": "AmazonSQS.SendMessage" },
          body: JSON.stringify({ QueueUrl: queueUrl, MessageBody: content }),
        },
        signal,
        policy,
      );
      const data = (await res.json()) as { MessageId?: string };
      // Like the chat nodes, sending passes the input on.
      return { text: input, meta: { queueUrl, messageId: data.MessageId } };
    }
  }
}
