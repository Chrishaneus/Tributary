// A file that a node sends: from the files folder, or from an address. Its content doesn't go through the
// run, so it can be larger than what a File node reads, and never ends up in the run's history.
import { MAX_ATTACHMENT_BYTES } from "#lib/common/constants";
import { isAddress } from "#lib/common/validation/setting-checks.ts";
import { readBytesUpTo } from "#lib/server/http/http-reply.ts";
import {
  endingOfType,
  typeOfName,
  UNKNOWN_TYPE,
} from "#lib/server/nodes/files/file-types.ts";
import { resolveInside } from "#lib/server/nodes/files/files.ts";
import type { Attachment } from "#lib/server/nodes/files/types.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const inMegabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

const tooLarge = (
  name: string,
  limit: number,
) => new Error(`"${name}" is larger than ${inMegabytes(limit)}.`);

function kindOfType(type: string): Attachment["kind"] {
  // Services take SVGs only as documents.
  const kind = type === "image/svg+xml" ? "file" : type.split("/")[0];

  return kind === "image" || kind === "video" || kind === "audio" ? kind : "file";
}

/** The name at the end of an address, without what a path or header can't hold. */
function nameInAddress(
  url: string,
  type: string,
): string {
  const last = new URL(url).pathname.split("/").pop() ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A stray % in the address: the name stays as written.
  }

  name = name.replace(/[\p{Cc}"/\\]/gu, "_").slice(-100) || "file";

  return path.extname(name) ? name : `${name}${endingOfType(type)}`;
}

const VAGUE_TYPES = [UNKNOWN_TYPE, "binary/octet-stream", "text/plain"];

async function download(
  url: string,
  signal: AbortSignal,
  policy: NetworkPolicy,
): Promise<Omit<Attachment, "kind">> {
  const response = await guardedFetch(
    url,
    {
      method: "GET",
      headers: {},
      signal,
    },
    policy,
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`The file's address answered ${response.status}.`);
  }

  const given = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const name = nameInAddress(url, given);
  const { bytes, isCut } = await readBytesUpTo(response, MAX_ATTACHMENT_BYTES);
  if (isCut) {
    throw tooLarge(name, MAX_ATTACHMENT_BYTES);
  }

  // Some servers give every file one of these types: then the name says more, if it has a known ending.
  const fromName = typeOfName(name);
  const isVague = !given || VAGUE_TYPES.includes(given);
  const type = isVague && (!given || fromName !== UNKNOWN_TYPE) ? fromName : given;

  return { name, type, bytes: Buffer.from(bytes) };
}

async function fromFolder(relative: string): Promise<Omit<Attachment, "kind">> {
  const target = await resolveInside(relative);
  const info = await stat(target).catch(() => null);
  if (!info?.isFile()) {
    throw new Error(`There's no file "${relative}" in the files folder.`);
  }

  const name = path.basename(target);
  if (info.size > MAX_ATTACHMENT_BYTES) {
    throw tooLarge(name, MAX_ATTACHMENT_BYTES);
  }

  return { name, type: typeOfName(name), bytes: await readFile(target) };
}

/** Reads the file a node sends, given as a path in the files folder or an http(s):// address. */
export async function loadAttachment(
  reference: string,
  signal: AbortSignal,
  policy: NetworkPolicy,
): Promise<Attachment> {
  const place = reference.trim();
  const file = isAddress(place) ? await download(place, signal, policy) : await fromFolder(place);
  if (!file.bytes.byteLength) {
    throw new Error(`"${file.name}" is empty.`);
  }

  return { ...file, kind: kindOfType(file.type) };
}

/** The same, for a setting that may be empty. */
export const optionalAttachment = async (
  reference: string,
  signal: AbortSignal,
  policy: NetworkPolicy,
) => (reference.trim() ? loadAttachment(reference, signal, policy) : undefined);

/** Throws when a file is over a service's own limit. */
export function checkAttachmentSize(
  file: Attachment,
  service: string,
  megabytes: number,
): void {
  if (file.bytes.byteLength > megabytes * 1024 * 1024) {
    throw new Error(
      `${service} takes ${file.kind === "file" ? "files" : `${file.kind} files`} up to ${megabytes} MB; "${file.name}" is ${(file.bytes.byteLength / 1024 / 1024).toFixed(1)} MB.`,
    );
  }
}

/** A form with text fields and the file, for an upload. */
export function uploadForm(
  fields: Record<string, string>,
  fileField: string,
  file: Attachment,
): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.append(name, value);
  }

  form.append(fileField, new Blob([file.bytes], { type: file.type }), file.name);

  return form;
}

/** What a run's record says about the file a node sent. */
export const attachmentMeta = (file: Attachment | undefined) =>
  file ? { file: file.name, fileBytes: file.bytes.byteLength } : {};
