/** A run's row in the history database, without its steps. */
export interface RunSummaryRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  trigger: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  error: string | null;
  /** A JSON list, or null when there are none. */
  failed_steps: string | null;
}

/** Encrypts text with a key that only this person's system account can use. Both sides of it are plain strings. */
export interface SecretCipher {
  encrypt: (text: string) => string;
  decrypt: (text: string) => string;
}

/** A run that hasn't ended, as far as the history knows. */
export interface UnfinishedRunRow {
  id: string;
  /** The process it's under way in. */
  process_id: number | null;
  started_at: string;
  nodes: string;
}
