import type { TextResult } from "#lib/server/engine/types.ts";
import {
  checkSize,
  contentTypeFor,
  folderPrefix,
  MAX_LIST,
  readLimited,
  secretValue,
  sortEntries,
  type ListEntry,
} from "#lib/server/nodes/cloud/common.ts";
import {
  CLOUD_PLATFORM_SCOPE,
  googleToken,
  parseServiceAccountKey,
  type ServiceAccountKey,
} from "#lib/server/nodes/cloud/google-auth.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import type { GcpConfig } from "#lib/common/types.ts";

const STORAGE = "https://storage.googleapis.com";
const PUBSUB = "https://pubsub.googleapis.com";

/** The message in a Google API error reply, without the rest of it. */
function errorMessage(body: string): string {
  try {
    const data = JSON.parse(body) as {
      error?:
        | {
            message?: string;
            status?: string;
          }
        | string;
      message?: string;
    };
    if (typeof data.error === "object" && data.error) {
      return [data.error.status, data.error.message].filter(Boolean).join(": ");
    }

    if (typeof data.error === "string") return data.error;
    if (data.message) return data.message;
  } catch {
    // Not JSON.
  }
  return body.slice(0, 200);
}

function hint(status: number): string {
  if (status === 401) return " The sign-in was refused; check the service account key.";
  if (status === 403) return " Check that the service account has a role allowing this, on this resource.";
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
    body?: string;
  };
  token: string;
  signal: AbortSignal;
  policy: NetPolicy;
}): Promise<Response> {
  const response = await guardedFetch(
    url,
    { method: init.method, headers: { ...init.headers, authorization: `Bearer ${token}` }, body: init.body, signal },
    policy,
  );
  if (!response.ok) {
    // A server that quotes the request back must not show the token, which works for an hour.
    const message = errorMessage(await response.text()).replaceAll(token, "[the token]");
    throw new Error(
      `Google Cloud answered ${response.status}: ${message}.${hint(response.status)}`.replace(/\.\./g, "."),
    );
  }

  return response;
}

/** projects/<project>/topics/<name>, taking the project from the key when only a name is given. */
function topicPath(topic: string, key: ServiceAccountKey): string {
  const t = topic.trim();
  if (t.startsWith("projects/")) return t;
  if (!key.project_id) throw new Error("Give the topic as projects/<project>/topics/<name>: the key names no project.");
  return `projects/${key.project_id}/topics/${t}`;
}

/** One Google Cloud node's run: its settings, with `object`, `content` and `url` filled in, and its key. */
interface GcpRun {
  c: GcpConfig;
  key: ServiceAccountKey;
  object: string;
  content: string;
  url: string;
  input: string;
  signal: AbortSignal;
  policy: NetPolicy;
}

/** Where a service's calls go: the node's own endpoint if it has one, else Google's address. */
const base = (c: GcpConfig, google: string) => c.endpoint.trim().replace(/\/+$/, "") || google;

const bucketName = (c: GcpConfig) => encodeURIComponent(c.bucket.trim());

const accessToken = ({ key, signal, policy }: GcpRun) =>
  googleToken({ key, want: { scope: CLOUD_PLATFORM_SCOPE }, signal, policy });

async function getObject(run: GcpRun): Promise<TextResult> {
  const { c, object, signal, policy } = run;
  const url = `${base(c, STORAGE)}/storage/v1/b/${bucketName(c)}/o/${encodeURIComponent(object)}?alt=media`;
  const response = await send({ url, init: { method: "GET" }, token: await accessToken(run), signal, policy });
  const text = await readLimited(response, `gs://${c.bucket}/${object}`);
  return {
    text,
    meta: {
      bucket: c.bucket,
      object,
      bytes: Buffer.byteLength(text),
      contentType: response.headers.get("content-type"),
    },
  };
}

async function putObject(run: GcpRun): Promise<TextResult> {
  const { c, object, content, input, signal, policy } = run;
  const bytes = checkSize(content);
  const params = new URLSearchParams({ uploadType: "media", name: object });
  const response = await send({
    url: `${base(c, STORAGE)}/upload/storage/v1/b/${bucketName(c)}/o?${params}`,
    init: { method: "POST", headers: { "content-type": contentTypeFor(content) }, body: content },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = (await response.json()) as { generation?: string };
  // Like the File node, writing passes the input on.
  return { text: input, meta: { bucket: c.bucket, object, bytes, generation: data.generation } };
}

/** Lists one "folder": objects directly under the prefix, and the folders below it. */
async function listObjects(run: GcpRun): Promise<TextResult> {
  const { c, object, signal, policy } = run;
  const prefix = folderPrefix(object);
  const params = new URLSearchParams({ prefix, delimiter: "/", maxResults: String(MAX_LIST) });
  const response = await send({
    url: `${base(c, STORAGE)}/storage/v1/b/${bucketName(c)}/o?${params}`,
    init: { method: "GET" },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = (await response.json()) as {
    items?: {
      name: string;
      size: string;
      updated: string;
    }[];
    prefixes?: string[];
    nextPageToken?: string;
  };

  const folders = (data.prefixes ?? []).map((p): ListEntry => ({
    name: p.slice(prefix.length),
    type: "folder",
    size: null,
    modified: null,
  }));

  const files = (data.items ?? [])
    .map((i): ListEntry => ({
      name: i.name.slice(prefix.length),
      type: "file",
      size: Number(i.size),
      modified: i.updated,
    }))
    .filter((f) => f.name !== "");

  const items = sortEntries([...folders, ...files]);
  return {
    text: JSON.stringify(items, null, 2),
    meta: { bucket: c.bucket, prefix, entries: items.length, truncated: Boolean(data.nextPageToken) },
  };
}

async function callService(run: GcpRun): Promise<TextResult> {
  const { c, key, content, signal, policy } = run;
  const url = new URL(run.url.trim());
  if (url.protocol !== "https:" && !c.endpoint.trim()) {
    throw new Error("The service's URL must start with https://.");
  }

  // Cloud Run and Cloud Functions take an ID token whose audience is the service's address.
  const idToken = await googleToken({ key, want: { audience: url.origin }, signal, policy });
  const response = await send({
    url: url.toString(),
    init:
      c.method === "GET"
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
  const { c, key, content, input, signal, policy } = run;
  if (!content) throw new Error("The message is empty.");

  checkSize(content);
  const topic = topicPath(c.topic, key);
  const response = await send({
    url: `${base(c, PUBSUB)}/v1/${topic}:publish`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ data: Buffer.from(content).toString("base64") }] }),
    },
    token: await accessToken(run),
    signal,
    policy,
  });

  const data = (await response.json()) as { messageIds?: string[] };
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
  policy: NetPolicy;
}): Promise<TextResult> {
  const key = parseServiceAccountKey(secretValue(config.keySecret), config.keySecret.trim());
  const run: GcpRun = { c: config, key, ...filled, input, signal, policy };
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
