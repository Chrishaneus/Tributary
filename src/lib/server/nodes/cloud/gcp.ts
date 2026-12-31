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
async function send(
  url: string,
  init: {
    method: string;
    headers?: Record<string, string>;
    body?: string;
  },
  token: string,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<Response> {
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

/** Runs a Google Cloud node. `object`, `content` and `url` arrive with their placeholders filled in. */
export async function runGcp(
  c: GcpConfig,
  filled: {
    object: string;
    content: string;
    url: string;
  },
  input: string,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<TextResult> {
  const key = parseServiceAccountKey(secretValue(c.keySecret), c.keySecret.trim());
  const base = (google: string) => c.endpoint.trim().replace(/\/+$/, "") || google;
  const accessToken = () => googleToken(key, { scope: CLOUD_PLATFORM_SCOPE }, signal, policy);
  const bucket = encodeURIComponent(c.bucket.trim());
  const { object, content } = filled;

  switch (c.action) {
    case "gcs-get": {
      const url = `${base(STORAGE)}/storage/v1/b/${bucket}/o/${encodeURIComponent(object)}?alt=media`;
      const response = await send(url, { method: "GET" }, await accessToken(), signal, policy);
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
    case "gcs-put": {
      const bytes = checkSize(content);
      const params = new URLSearchParams({ uploadType: "media", name: object });
      const response = await send(
        `${base(STORAGE)}/upload/storage/v1/b/${bucket}/o?${params}`,
        { method: "POST", headers: { "content-type": contentTypeFor(content) }, body: content },
        await accessToken(),
        signal,
        policy,
      );
      const data = (await response.json()) as { generation?: string };
      // Like the File node, writing passes the input on.
      return { text: input, meta: { bucket: c.bucket, object, bytes, generation: data.generation } };
    }
    case "gcs-list": {
      // Lists one "folder": objects directly under the prefix, and the folders below it.
      const prefix = folderPrefix(object);
      const params = new URLSearchParams({ prefix, delimiter: "/", maxResults: String(MAX_LIST) });
      const response = await send(
        `${base(STORAGE)}/storage/v1/b/${bucket}/o?${params}`,
        { method: "GET" },
        await accessToken(),
        signal,
        policy,
      );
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
    case "run-call": {
      const url = new URL(filled.url.trim());
      if (url.protocol !== "https:" && !c.endpoint.trim()) {
        throw new Error("The service's URL must start with https://.");
      }
      // Cloud Run and Cloud Functions take an ID token whose audience is the service's address.
      const idToken = await googleToken(key, { audience: url.origin }, signal, policy);
      const response = await send(
        url.toString(),
        c.method === "GET"
          ? { method: "GET" }
          : { method: "POST", headers: { "content-type": contentTypeFor(content) }, body: content },
        idToken,
        signal,
        policy,
      );
      const text = await readLimited(response, "The service's reply");
      return {
        text,
        meta: { url: url.toString(), status: response.status, contentType: response.headers.get("content-type") },
      };
    }
    case "pubsub-publish": {
      if (!content) throw new Error("The message is empty.");
      checkSize(content);
      const topic = topicPath(c.topic, key);
      const response = await send(
        `${base(PUBSUB)}/v1/${topic}:publish`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: [{ data: Buffer.from(content).toString("base64") }] }),
        },
        await accessToken(),
        signal,
        policy,
      );
      const data = (await response.json()) as { messageIds?: string[] };
      // Like the chat nodes, publishing passes the input on.
      return { text: input, meta: { topic, messageId: data.messageIds?.[0] } };
    }
  }
}
