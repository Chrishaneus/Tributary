// Helpers shared by the cloud provider nodes (AWS, Google Cloud, Azure).
import { MAX_FILE_BYTES } from "#lib/common/constants";
import type { FileEncoding } from "#lib/common/types";
import { bytesAsText, contentBytes } from "#lib/server/nodes/files/file-content.ts";
import { typeOfName } from "#lib/server/nodes/files/file-types.ts";
import { readBytesUpTo } from "#lib/server/http/http-reply.ts";
import type { ListEntry } from "#lib/server/nodes/cloud/types.ts";
import { requireSecret } from "#lib/server/security";

/** Most files listed at once. */
export const MAX_LIST = 1000;

/** The value of the secret SECRET_<name>; throws, naming it, when it isn't set. */
export const secretValue = (
  name: string,
  what = "credential",
) => requireSecret(name, what);

/** Reads a reply's bytes, refusing more than 5 MB. */
async function readLimitedBytes(
  response: Response,
  what: string,
): Promise<Uint8Array> {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_FILE_BYTES) {
    throw new Error(`${what} is larger than 5 MB.`);
  }

  const { bytes, isCut } = await readBytesUpTo(response, MAX_FILE_BYTES);
  if (isCut) {
    throw new Error(`${what} is larger than 5 MB.`);
  }

  return bytes;
}

/** Reads a reply as text, refusing more than 5 MB and binary files. */
export async function readLimited(
  response: Response,
  what: string,
): Promise<string> {
  const bytes = await readLimitedBytes(response, what);
  if (bytes.includes(0)) {
    throw new Error(`${what} isn't text (it looks like a binary file).`);
  }

  return bytesAsText(bytes, "text");
}

/** Reads a stored file the way its node passes files on, refusing more than 5 MB. */
export async function readFileReply(
  response: Response,
  encoding: FileEncoding,
  what: string,
): Promise<{
  text: string;
  bytes: number;
}> {
  const bytes = await readLimitedBytes(response, what);
  if (encoding === "text" && bytes.includes(0)) {
    throw new Error(`${what} isn't text (it looks like a binary file). Choose Base64 to read it.`);
  }

  return { text: bytesAsText(bytes, encoding), bytes: bytes.byteLength };
}

/** What a node sends to write a file: its bytes, and their type. */
export function fileToWrite(
  content: string,
  encoding: FileEncoding,
  name: string,
): {
  body: Uint8Array<ArrayBuffer>;
  contentType: string;
} {
  return {
    body: contentBytes(content, encoding),
    contentType: encoding === "base64" ? typeOfName(name) : contentTypeFor(content),
  };
}

/** Refuses content over 5 MB before it's sent. */
export function checkSize(content: string): number {
  const bytes = Buffer.byteLength(content);
  if (bytes > MAX_FILE_BYTES) {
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
