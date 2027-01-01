import { errorDetail, hideValue, jsonFields, readText } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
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
import type { ListEntry, ServiceAccountKey } from "#lib/server/nodes/cloud/types.ts";
import { CLOUD_PLATFORM_SCOPE, googleToken, parseServiceAccountKey } from "#lib/server/nodes/cloud/google-auth.ts";
import { guardedFetch, type NetworkPolicy, type RequestBody } from "#lib/server/security";
import type { GcpConfig } from "#lib/common/types";

const STORAGE = "https://storage.googleapis.com";
const PUBSUB = "https://pubsub.googleapis.com";

/** The message in a Google API error reply, without the rest of it. */
function errorMessage(body: string): string {
  const data = jsonFields(body);
  const error = data.error as
    | {
        status?: string;
        message?: string;
      }
    | string
    | undefined;
  const status = typeof error === "object" ? error?.status : undefined;

  return [
    status,
    errorDetail({
      text: body,
      data,
    }),
  ]
    .filter(Boolean)
    .join(": ");
}

function hint(status: number): string {
  if (status === 401) {
    return " The sign-in was refused; check the service account key.";
  }

  if (status === 403) {
    return " Check that the service account has a role allowing this, on this resource.";
  }

  return "";
}

/** Sends a call with a bearer token, and fails with Google's message (without the token) on an error. */
async function send({
  url,
  init,
  token,
  signal,
  policy,
}: {
  url: string;
  init: {
    method: string;
    headers?: Record<string, string>;
    body?: RequestBody;
  };
  token: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<Response> {
  const response = await guardedFetch(
    url,
    {
      method: init.method,
      headers: { ...init.headers, authorization: `Bearer ${token}` },
      body: init.body,
      signal,
    },
    policy,
  );
  if (!response.ok) {
    // A server that quotes the request back must not show the token, which works for an hour.
    const message = hideValue(errorMessage(await readText(response)), token);
    throw new Error(
      `Google Cloud answered ${response.status}: ${message}.${hint(response.status)}`.replace(/\.\./g, "."),
    );
  }

  return response;
}

/** projects/<project>/topics/<name>, taking the project from the key when only a name is given. */
function topicPath(
  topic: string,
  key: ServiceAccountKey,
): string {
  const trimmed = topic.trim();
  if (trimmed.startsWith("projects/")) {
    return trimmed;
  }

  if (!key.project_id) {
    throw new Error("Give the topic as projects/<project>/topics/<name>: the key names no project.");
  }

  return `projects/${key.project_id}/topics/${trimmed}`;
}

/** One Google Cloud node's run: its settings, with `object`, `content` and `url` filled in, and its key. */
interface GcpRun {
  config: GcpConfig;
  key: ServiceAccountKey;
  object: string;
  content: string;
  url: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** Where a service's calls go: the node's own endpoint if it has one, else Google's address. */
const base = (
  config: GcpConfig,
  google: string,
) => config.endpoint.trim().replace(/\/+$/, "") || google;

const bucketName = (config: GcpConfig) => encodeURIComponent(config.bucket.trim());

const accessToken = ({
  key,
  signal,
  policy,
}: GcpRun) =>
  googleToken({
    key,
    want: { scope: CLOUD_PLATFORM_SCOPE },
    signal,
    policy,
  });

async function getObject(run: GcpRun): Promise<TextResult> {
  const { config, object, signal, policy } = run;
  const url = `${base(config, STORAGE)}/storage/v1/b/${bucketName(config)}/o/${encodeURIComponent(object)}?alt=media`;
  const response = await send({
    url,
    init: { method: "GET" },
    token: await accessToken(run),
    signal,
    policy,
  });
  const { text, bytes } = await readFileReply(response, config.encoding, `gs://${config.bucket}/${object}`);

  return {
    text,
    meta: {
      bucket: config.bucket,
      object,
      bytes,
      contentType: response.headers.get("content-type"),
    },
  };
}

async function putObject(run: GcpRun): Promise<TextResult> {
  const { config, object, content, input, signal, policy } = run;
  const { body, contentType } = fileToWrite(content, config.encoding, object);
  const params = new URLSearchParams({
    uploadType: "media",
    name: object,
  });
  const response = await send({
    url: `${base(config, STORAGE)}/upload/storage/v1/b/${bucketName(config)}/o?${params}`,
    init: { method: "POST", headers: { "content-type": contentType }, body },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = JSON.parse(await readText(response)) as { generation?: string };

  // Like the File node, writing passes the input on.
  return { text: input, meta: { bucket: config.bucket, object, bytes: body.byteLength, generation: data.generation } };
}

/** Lists one "folder": objects directly under the prefix, and the folders below it. */
async function listObjects(run: GcpRun): Promise<TextResult> {
  const { config, object, signal, policy } = run;
  const prefix = folderPrefix(object);
  const params = new URLSearchParams({
    prefix,
    delimiter: "/",
    maxResults: String(MAX_LIST),
  });
  const response = await send({
    url: `${base(config, STORAGE)}/storage/v1/b/${bucketName(config)}/o?${params}`,
    init: { method: "GET" },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = JSON.parse(await readText(response)) as {
    items?: {
      name: string;
      size: string;
      updated: string;
    }[];
    prefixes?: string[];
    nextPageToken?: string;
  };

  const folders = (data.prefixes ?? []).map((folder): ListEntry => ({
    name: folder.slice(prefix.length),
    type: "folder",
    size: null,
    modified: null,
  }));

  const files = (data.items ?? [])
    .map((item): ListEntry => ({
      name: item.name.slice(prefix.length),
      type: "file",
      size: Number(item.size),
      modified: item.updated,
    }))
    .filter((file) => file.name !== "");

  const items = sortEntries([...folders, ...files]);

  return {
    text: JSON.stringify(items, null, 2),
    meta: { bucket: config.bucket, prefix, entries: items.length, truncated: Boolean(data.nextPageToken) },
  };
}

async function callService(run: GcpRun): Promise<TextResult> {
  const { config, key, content, signal, policy } = run;
  const url = new URL(run.url.trim());
  if (url.protocol !== "https:" && !config.endpoint.trim()) {
    throw new Error("The service's URL must start with https://.");
  }

  // Cloud Run and Cloud Functions take an ID token whose audience is the service's address.
  const idToken = await googleToken({
    key,
    want: { audience: url.origin },
    signal,
    policy,
  });
  const response = await send({
    url: url.toString(),
    init:
      config.method === "GET"
        ? { method: "GET" }
        : { method: "POST", headers: { "content-type": contentTypeFor(content) }, body: content },
    token: idToken,
    signal,
    policy,
  });

  const text = await readLimited(response, "The service's reply");

  return {
    text,
    meta: { url: url.toString(), status: response.status, contentType: response.headers.get("content-type") },
  };
}

async function publish(run: GcpRun): Promise<TextResult> {
  const { config, key, content, input, signal, policy } = run;
  if (!content) {
    throw new Error("The message is empty.");
  }

  checkSize(content);
  const topic = topicPath(config.topic, key);
  const response = await send({
    url: `${base(config, PUBSUB)}/v1/${topic}:publish`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ data: Buffer.from(content).toString("base64") }] }),
    },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = JSON.parse(await readText(response)) as { messageIds?: string[] };

  // Like the chat nodes, publishing passes the input on.
  return { text: input, meta: { topic, messageId: data.messageIds?.[0] } };
}

/** Runs a Google Cloud node. `object`, `content` and `url` arrive with their placeholders filled in. */
export async function runGcp({
  config,
  filled,
  input,
  signal,
  policy,
}: {
  config: GcpConfig;
  filled: {
    object: string;
    content: string;
    url: string;
  };
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  const key = parseServiceAccountKey(secretValue(config.keySecret), config.keySecret.trim());
  const run: GcpRun = { config, key, ...filled, input, signal, policy };
  switch (config.action) {
    case "gcs-get":
      return getObject(run);
    case "gcs-put":
      return putObject(run);
    case "gcs-list":
      return listObjects(run);
    case "run-call":
      return callService(run);
    case "pubsub-publish":
      return publish(run);
  }
}
