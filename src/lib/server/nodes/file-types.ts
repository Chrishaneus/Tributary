// File types by name, for uploads: services want to know what they're given.
import path from "node:path";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  amr: "audio/amr",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  pdf: "application/pdf",
  zip: "application/zip",
  gz: "application/gzip",
  json: "application/json",
  xml: "application/xml",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  html: "text/html",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** What a file with no known type is sent as. */
export const UNKNOWN_TYPE = "application/octet-stream";

/** A file's type, from the end of its name. */
export const typeOfName = (name: string) => TYPES[path.extname(name).slice(1).toLowerCase()] ?? UNKNOWN_TYPE;

/** The usual file ending of a type, such as ".jpg", or nothing for one that isn't known. */
export function endingOfType(type: string): string {
  const ending = Object.keys(TYPES).find((ending) => TYPES[ending] === type);
  return ending ? `.${ending}` : "";
}
