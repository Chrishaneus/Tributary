// Files that nodes read, write and send.

/** The most a File or cloud node reads or writes: its content goes through the run. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The ways a File or cloud node passes a file's content on: as text, or any file's bytes in base64. */
export const FILE_ENCODINGS = ["text", "base64"] as const;

/** The most a messaging or social media node sends; the services have limits of their own. */
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
