import type { BrowserConfig } from "#lib/common/types";

export interface BrowserRequest {
  url: string;
  action: BrowserConfig["action"];
  selector: string;
  waitFor: string;
}

/** Chat services that take messages through a webhook URL. */
export type ChatService = "slack" | "discord" | "teams";

export interface EmailRequest {
  to: string;
  subject: string;
  body: string;
  html: boolean;
  file?: Attachment;
  /** Sender address; empty uses the login name from the SMTP URL. */
  from: string;
  /** Secret holding the SMTP URL, such as smtps://user:password@smtp.example.com:465. */
  smtpSecret: string;
}

export interface FeedItem {
  title: string;
  link: string;
  published: string;
  summary: string;
}

/** A query for scripts/read-sqlite.js. */
export interface SqliteRequest {
  /** The database file's full path. */
  file: string;
  query: string;
  params: string[];
  maxRows: number;
  timeoutMs: number;
}

/** What scripts/read-sqlite.js answers: the rows, SQLite's error, or that the file couldn't be opened. */
export type SqliteAnswer = { rows: Record<string, unknown>[] } | { error: string } | { unreadable: true };

/** A file that a node sends, read whole. */
export interface Attachment {
  name: string;
  /** Its MIME type, such as image/png. */
  type: string;
  /** What services treat it as. */
  kind: "image" | "video" | "audio" | "file";
  bytes: Buffer<ArrayBuffer>;
}

export interface ChatServiceInfo {
  name: string;
  /** The JSON body the service expects for a plain message. */
  payload: (text: string) => unknown;
  /** Longest message the service accepts, if it has a limit. */
  maxLength?: number;
}

/** A running scripts/read-sqlite.js. */
export interface SqliteReader {
  send: (request: SqliteRequest) => void;
  /** Ends the process at once, also in the middle of a query. */
  stop: () => void;
}

export interface SqliteReaderEvents {
  onAnswer: (answer: SqliteAnswer) => void;
  onFailure: (error: Error) => void;
}
