// How a file's bytes go through a run, which passes text along: as the text they are, or as base64.
import { MAX_FILE_BYTES } from "#lib/common/constants";
import type { FileEncoding } from "#lib/common/types";

const BASE64 = /^[A-Za-z0-9+/_-]*={0,2}$/;

/** The bytes in base64 text, which may have line breaks, or "data:image/png;base64," before it. */
function fromBase64(text: string): Buffer<ArrayBuffer> {
  const plain = text.replace(/^\s*data:[^,]*;base64,/, "").replace(/\s+/g, "");
  if (!BASE64.test(plain)) {
    throw new Error("The content isn't base64. Choose Text to write it as it is.");
  }

  return Buffer.from(plain, "base64");
}

/** The bytes to write for a node's content. Refuses more than 5 MB. */
export function contentBytes(
  content: string,
  encoding: FileEncoding,
): Buffer<ArrayBuffer> {
  const bytes = encoding === "base64" ? fromBase64(content) : Buffer.from(content);
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error("The content is larger than 5 MB.");
  }

  return bytes;
}

/** A file's bytes as the node's output. */
export const bytesAsText = (
  bytes: Uint8Array,
  encoding: FileEncoding,
) =>
  encoding === "base64"
    ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")
    : new TextDecoder().decode(bytes);
