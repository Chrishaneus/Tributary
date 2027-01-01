/** A file that a node sends, read whole. */
export interface Attachment {
  name: string;
  /** Its MIME type, such as image/png. */
  type: string;
  /** What services treat it as. */
  kind: "image" | "video" | "audio" | "file";
  bytes: Buffer<ArrayBuffer>;
}
