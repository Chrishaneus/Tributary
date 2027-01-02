import type { Reply } from "#lib/server/http/types.ts";

/** The fields of a JSON object, or none when `text` isn't one. */
export function jsonFields<T extends object = Record<string, unknown>>(text: string): Partial<T> {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

/** The most read of a reply that's needed whole, such as an API's answer. */
const MAX_REPLY_BYTES = 10 * 1024 * 1024;

/**
 * Reads a reply's first `maxBytes`, then stops the download, so a huge or endless reply never fills the
 * memory. The limit counts bytes after decompression.
 */
export async function readBytesUpTo(
  response: Response,
  maxBytes: number,
): Promise<{
  bytes: Uint8Array;
  isCut: boolean;
}> {
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = response.body?.getReader();
  while (reader && received <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    chunks.push(value);
    received += value.byteLength;
  }

  const isCut = received > maxBytes;
  if (isCut) {
    await reader?.cancel().catch(() => {});
  }

  return { bytes: Buffer.concat(chunks).subarray(0, maxBytes), isCut };
}

/** Like readBytesUpTo, as text. A character cut in half at the end is left out. */
export async function readTextUpTo(
  response: Response,
  maxBytes: number,
): Promise<{
  text: string;
  isCut: boolean;
}> {
  const { bytes, isCut } = await readBytesUpTo(response, maxBytes);

  return { text: new TextDecoder().decode(bytes, { stream: isCut }), isCut };
}

/** A reply's text; throws when it's larger than any answer should be. */
export async function readText(response: Response): Promise<string> {
  const { text, isCut } = await readTextUpTo(response, MAX_REPLY_BYTES);
  if (isCut) {
    throw new Error(`The reply is larger than ${MAX_REPLY_BYTES / 1024 / 1024} MB.`);
  }

  return text;
}

/** The most downloaded of a reply whose end is needed, and the most kept of it. */
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const END_BYTES = 256 * 1024;

/** A long reply's last part as text, such as a log's, without keeping the rest. */
export async function readTextEnd(response: Response): Promise<string> {
  let end = Buffer.alloc(0);
  let received = 0;
  for await (const chunk of response.body ?? []) {
    received += chunk.byteLength;
    if (received > MAX_DOWNLOAD_BYTES) {
      throw new Error(`The reply is larger than ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB.`);
    }

    end = Buffer.concat([end, chunk]).subarray(-END_BYTES);
  }

  return new TextDecoder().decode(end);
}

/** Reads a reply to its end, as text and as JSON fields. */
export async function readReply<T extends object = Record<string, unknown>>(response: Response): Promise<Reply<T>> {
  const text = await readText(response);
  return { text, data: jsonFields<T>(text) };
}

/** `text` with a token or password replaced, since a service may quote the request back. */
export const hideValue = (
  text: string,
  value: string,
  shownAs = "[the token]",
) => (value ? text.replaceAll(value, () => shownAs) : text);

/**
 * Why a request failed, in the service's own words: the message in the places services put it, or else the
 * start of the reply.
 */
export function errorDetail(
  {
    text,
    data,
  }: Reply<object>,
  maxLength = 200,
): string {
  const { error, error_description, detail, message } = data as Record<string, unknown>;
  const nested = typeof error === "object" && error !== null ? (error as { message?: unknown }).message : error;
  const given = [error_description, nested, detail, message].find(
    (candidate) => typeof candidate === "string" && candidate !== "",
  );

  return (given as string | undefined) ?? text.slice(0, maxLength);
}
