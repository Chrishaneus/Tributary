import { jsonFields, readText } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { createHmac } from "node:crypto";
import {
  checkSize,
  contentTypeFor,
  fileToWrite,
  folderPrefix,
  MAX_LIST,
  readFileReply,
  readLimited,
  secretValue,
  sortEntries,
} from "#lib/server/nodes/cloud/common.ts";
import type { ListEntry } from "#lib/server/nodes/cloud/types.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";
import type { AzureConfig } from "#lib/common/types";

/** The Blob Storage REST version the calls use. */
const STORAGE_VERSION = "2021-12-02";
/** How long a Service Bus token made for one send is valid. */
const SAS_SECONDS = 600;

/** Reads "Name=value;Name=value" connection strings. Values may contain "=" (base64 keys do). */
export function parseConnectionString(text: string): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const part of text.split(";")) {
    const at = part.indexOf("=");
    if (at > 0) {
      parts[part.slice(0, at).trim()] = part.slice(at + 1).trim();
    }
  }

  return parts;
}

interface StorageAccount {
  name: string;
  /** The blob service's address, such as https://acct.blob.core.windows.net (or an emulator's). */
  blobEndpoint: string;
  /** Base64 account key, for SharedKey signing. */
  key?: string;
  /** A SAS token, used instead of a key. */
  sas?: string;
}

function storageAccount(secretName: string): StorageAccount {
  const parts = parseConnectionString(secretValue(secretName));
  const sas = parts.SharedAccessSignature?.replace(/^\?/, "");
  const name = parts.AccountName;
  let blobEndpoint = parts.BlobEndpoint;
  if (!blobEndpoint && name) {
    blobEndpoint = `${parts.DefaultEndpointsProtocol || "https"}://${name}.blob.${parts.EndpointSuffix || "core.windows.net"}`;
  }

  if (
    !blobEndpoint ||
    (!parts.AccountKey && !sas) ||
    (parts.AccountKey && !name)
  ) {
    throw new Error(
      `SECRET_${secretName} isn't a storage connection string: it needs AccountName and AccountKey (or BlobEndpoint and SharedAccessSignature).`,
    );
  }

  return { name: name ?? "", blobEndpoint: blobEndpoint.replace(/\/+$/, ""), key: parts.AccountKey, sas };
}

/**
 * Signs a Blob Storage request with the account key (Azure's SharedKey scheme): the method, the standard
 * headers, the x-ms- headers and the resource, HMAC-SHA256 with the key.
 */
export function sharedKeyAuthorization({
  account,
  method,
  url,
  headers,
}: {
  account: {
    name: string;
    key: string;
  };
  method: string;
  url: URL;
  headers: Record<string, string>;
}): string {
  const header = (name: string) => headers[name] ?? "";
  const length = header("content-length") === "0" ? "" : header("content-length");
  const msHeaders = Object.keys(headers)
    .filter((name) => name.startsWith("x-ms-"))
    .sort()
    .map((name) => `${name}:${headers[name].trim()}\n`)
    .join("");

  const params = [...new Set([...url.searchParams.keys()].map((name) => name.toLowerCase()))].sort();
  const resource =
    `/${account.name}${url.pathname}` +
    params.map((name) => `\n${name}:${url.searchParams.getAll(name).sort().join(",")}`).join("");
  const toSign = [
    method,
    header("content-encoding"),
    header("content-language"),
    length,
    header("content-md5"),
    header("content-type"),
    "", // Date: x-ms-date is used instead.
    header("if-modified-since"),
    header("if-match"),
    header("if-none-match"),
    header("if-unmodified-since"),
    header("range"),
    msHeaders + resource,
  ].join("\n");

  const signature = createHmac("sha256", Buffer.from(account.key, "base64")).update(toSign, "utf8").digest("base64");

  return `SharedKey ${account.name}:${signature}`;
}

/** The message in an Azure error reply (XML or JSON), without the rest of it. */
function errorMessage(body: string): string {
  const xml = (tag: string) => body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];
  const code = xml("Code");
  const message = xml("Message") ?? xml("Detail");
  if (code || message) {
    return [code, message?.split("\n")[0]].filter(Boolean).join(": ");
  }

  const data = jsonFields<{
    error: {
      code?: string;
      message?: string;
    };
    message: string;
  }>(body);

  return [data.error?.code, data.error?.message ?? data.message].filter(Boolean).join(": ") || body.slice(0, 200);
}

function hint(
  status: number,
  message: string,
): string {
  if (
    status === 401 ||
    status === 403 ||
    /AuthenticationFailed|AuthorizationFailure/.test(message)
  ) {
    return " Check the connection string or key secret, and that it's allowed to do this.";
  }

  return "";
}

async function check(
  response: Response,
  hide: string[] = [],
): Promise<Response> {
  if (response.ok) {
    return response;
  }

  let message = errorMessage(await readText(response));
  // A server that quotes the request back must not show a signature or token.
  for (const value of hide) {
    if (value) {
      message = message.replaceAll(value, "[the signature]");
    }
  }

  throw new Error(
    `Azure answered ${response.status}: ${message}.${hint(response.status, message)}`.replace(/\.\./g, "."),
  );
}

interface BlobRequest {
  account: StorageAccount;
  method: "GET" | "PUT";
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** Sends a Blob Storage request, signed with the account key or carrying the SAS token. */
async function blobCall(request: BlobRequest): Promise<Response> {
  const { account, method, path, query = {}, body, signal, policy } = request;
  const url = new URL(`${account.blobEndpoint}/${path}`);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }

  const headers: Record<string, string> = {
    "x-ms-date": new Date().toUTCString(),
    "x-ms-version": STORAGE_VERSION,
    ...request.headers,
  };
  if (body !== undefined) {
    headers["content-length"] = String(Buffer.byteLength(body));
  }

  let authorization = "";
  if (account.key) {
    authorization = sharedKeyAuthorization({
      account: { name: account.name, key: account.key },
      method,
      url,
      headers,
    });
    headers.authorization = authorization;
  } else {
    for (const [name, value] of new URLSearchParams(account.sas)) {
      url.searchParams.set(name, value);
    }
  }

  // fetch sets Content-Length itself, from the body; it was only needed for the signature.
  const { "content-length": _length, ...sent } = headers;
  const response = await guardedFetch(
    url.toString(),
    {
      method,
      headers: sent,
      body,
      signal,
    },
    policy,
  );

  return check(response, [authorization.split(":").pop() ?? "", new URLSearchParams(account.sas).get("sig") ?? ""]);
}

const encodePath = (name: string) => name.split("/").map(encodeURIComponent).join("/");

/** A Service Bus SAS token for `resource`, from the namespace's connection string. */
export function serviceBusToken({
  resource,
  keyName,
  key,
  now = Date.now(),
}: {
  resource: string;
  keyName: string;
  key: string;
  now?: number;
}): string {
  const encodedResource = encodeURIComponent(resource.toLowerCase());
  const expiry = Math.floor(now / 1000) + SAS_SECONDS;
  const itemSignal = createHmac("sha256", key).update(`${encodedResource}\n${expiry}`, "utf8").digest("base64");

  return `SharedAccessSignature sr=${encodedResource}&sig=${encodeURIComponent(itemSignal)}&se=${expiry}&skn=${encodeURIComponent(keyName)}`;
}

/** One Azure node's run: its settings, with `blob`, `content` and `url` filled in. */
interface AzureRun {
  config: AzureConfig;
  blob: string;
  content: string;
  url: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

async function getBlob(run: AzureRun): Promise<TextResult> {
  const { config, blob, signal, policy } = run;
  const account = storageAccount(config.storageSecret.trim());
  const container = encodeURIComponent(config.container.trim());
  const response = await blobCall({
    account,
    method: "GET",
    path: `${container}/${encodePath(blob)}`,
    signal,
    policy,
  });

  const { text, bytes } = await readFileReply(response, config.encoding, `${config.container}/${blob}`);

  return {
    text,
    meta: {
      container: config.container,
      blob,
      bytes,
      contentType: response.headers.get("content-type"),
    },
  };
}

async function putBlob(run: AzureRun): Promise<TextResult> {
  const { config, blob, content, input, signal, policy } = run;
  const { body, contentType } = fileToWrite(content, config.encoding, blob);
  const account = storageAccount(config.storageSecret.trim());
  const container = encodeURIComponent(config.container.trim());
  const response = await blobCall({
    account,
    method: "PUT",
    path: `${container}/${encodePath(blob)}`,
    headers: { "content-type": contentType, "x-ms-blob-type": "BlockBlob" },
    body,
    signal,
    policy,
  });

  // Like the File node, writing passes the input on.
  return {
    text: input,
    meta: {
      container: config.container,
      blob,
      bytes: body.byteLength,
      etag: response.headers.get("etag")?.replace(/"/g, ""),
    },
  };
}

/** Lists one "folder": blobs directly under the prefix, and the folders below it. */
async function listBlobs(run: AzureRun): Promise<TextResult> {
  const { config, blob, signal, policy } = run;
  const account = storageAccount(config.storageSecret.trim());
  const container = encodeURIComponent(config.container.trim());
  const prefix = folderPrefix(blob);
  const response = await blobCall({
    account,
    method: "GET",
    path: container,
    query: { restype: "container", comp: "list", delimiter: "/", maxresults: String(MAX_LIST), prefix },
    signal,
    policy,
  });

  const xml = await readText(response);
  const value = (
    block: string,
    tag: string,
  ) => decodeXml(block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] ?? "");
  const folders = [...xml.matchAll(/<BlobPrefix>([\s\S]*?)<\/BlobPrefix>/g)].map(([, block]): ListEntry => ({
    name: value(block, "Name").slice(prefix.length),
    type: "folder",
    size: null,
    modified: null,
  }));

  const files = [...xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)]
    .map(([, block]): ListEntry => ({
      name: value(block, "Name").slice(prefix.length),
      type: "file",
      size: Number(value(block, "Content-Length")),
      modified: new Date(value(block, "Last-Modified")).toISOString(),
    }))
    .filter((file) => file.name !== "");

  const items = sortEntries([...folders, ...files]);
  const truncated = value(xml, "NextMarker") !== "";

  return {
    text: JSON.stringify(items, null, 2),
    meta: { container: config.container, prefix, entries: items.length, truncated },
  };
}

async function callFunction(run: AzureRun): Promise<TextResult> {
  const { config, content, signal, policy } = run;
  const url = new URL(run.url.trim());
  if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname)) {
    throw new Error("The function's URL must start with https://.");
  }

  const key = config.functionKeySecret.trim() ? secretValue(config.functionKeySecret) : "";
  const headers: Record<string, string> = key ? { "x-functions-key": key } : {};
  const init =
    config.method === "GET"
      ? { method: "GET", headers }
      : { method: "POST", headers: { ...headers, "content-type": contentTypeFor(content) }, body: content };
  const response = await check(
    await guardedFetch(
      url.toString(),
      {
        ...init,
        signal,
      },
      policy,
    ),
  );
  const text = await readLimited(response, "The function's reply");

  return {
    text,
    meta: { url: url.toString(), status: response.status, contentType: response.headers.get("content-type") },
  };
}

async function sendToServiceBus(run: AzureRun): Promise<TextResult> {
  const { config, content, input, signal, policy } = run;
  if (!content) {
    throw new Error("The message is empty.");
  }

  checkSize(content);
  const name = config.serviceBusSecret.trim();
  const parts = parseConnectionString(secretValue(name));
  if (
    !parts.Endpoint ||
    !parts.SharedAccessKeyName ||
    !parts.SharedAccessKey
  ) {
    throw new Error(
      `SECRET_${name} isn't a Service Bus connection string: it needs Endpoint, SharedAccessKeyName and SharedAccessKey.`,
    );
  }

  const host = new URL(parts.Endpoint.replace(/^sb:/, "https:")).host;
  const resource = `https://${host}/${config.queue.trim()}`;
  const token = serviceBusToken({
    resource,
    keyName: parts.SharedAccessKeyName,
    key: parts.SharedAccessKey,
  });
  const response = await guardedFetch(
    `${resource}/messages`,
    {
      method: "POST",
      headers: { authorization: token, "content-type": contentTypeFor(content) },
      body: content,
      signal,
    },
    policy,
  );

  await check(response, [decodeURIComponent(token.match(/sig=([^&]+)/)?.[1] ?? "")]);

  // Like the chat nodes, sending passes the input on.
  return { text: input, meta: { queue: config.queue.trim(), namespace: host } };
}

/** Runs an Azure node. `blob`, `content` and `url` arrive with their placeholders filled in. */
export async function runAzure({
  config,
  filled,
  input,
  signal,
  policy,
}: {
  config: AzureConfig;
  filled: {
    blob: string;
    content: string;
    url: string;
  };
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const run: AzureRun = { config, ...filled, input, signal, policy };
  switch (config.action) {
    case "blob-get":
      return getBlob(run);
    case "blob-put":
      return putBlob(run);
    case "blob-list":
      return listBlobs(run);
    case "function-call":
      return callFunction(run);
    case "servicebus-send":
      return sendToServiceBus(run);
  }
}

const decodeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
