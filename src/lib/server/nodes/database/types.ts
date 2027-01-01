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
