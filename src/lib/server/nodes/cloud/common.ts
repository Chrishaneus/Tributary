// Helpers shared by the cloud provider nodes (AWS, Google Cloud, Azure).
import { requireSecret } from "#lib/server/security/secrets.ts";

/** The largest file read or written, as for the File node. */
export const MAX_OBJECT_BYTES = 5 * 1024 * 1024;
/** Most files listed at once. */
export const MAX_LIST = 1000;

/** One entry of a folder listing, the same shape as the File node's. */
export interface ListEntry {
  name: string;
  type: "file" | "folder";
  size: number | null;
  modified: string | null;
}

/** The value of the secret SECRET_<name>; throws, naming it, when it isn't set. */
export const secretValue = (
  name: string,
  what = "credential",
) => requireSecret(name, what);

/** Reads a reply as text, refusing more than 5 MB and binary files. */
export async function readLimited(
  response: Response,
  what: string,
): Promise<string> {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_OBJECT_BYTES) {
    throw new Error(`${what} is larger than 5 MB.`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_OBJECT_BYTES) {
    throw new Error(`${what} is larger than 5 MB.`);
  }

  if (bytes.includes(0)) {
    throw new Error(`${what} isn't text (it looks like a binary file).`);
  }

  return new TextDecoder().decode(bytes);
}

/** Refuses content over 5 MB before it's sent. */
export function checkSize(content: string): number {
  const bytes = Buffer.byteLength(content);
  if (bytes > MAX_OBJECT_BYTES) {
    throw new Error("The content is larger than 5 MB.");
  }

  return bytes;
}

export const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** The content type a written file gets: JSON when it parses as JSON, else plain text. */
export const contentTypeFor = (content: string) => (isJson(content) ? "application/json" : "text/plain; charset=utf-8");

/** A listing sorted by name, as the File node sorts. */
export const sortEntries = (entries: ListEntry[]) =>
  entries.sort((first, second) => first.name.localeCompare(second.name));

/** The folder prefix for listing: empty for the top, else ending in "/". */
export const folderPrefix = (folder: string) => (folder && !folder.endsWith("/") ? `${folder}/` : folder);
