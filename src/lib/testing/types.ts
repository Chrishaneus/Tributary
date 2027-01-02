export interface SentCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** The body parsed as JSON, or as a form. */
  json?: Record<string, unknown>;
  form?: Record<string, string>;
  /** The files in a form, or the body when it's a file by itself. */
  files?: Record<string, File>;
  bytes?: Uint8Array;
}

/** A stand-in for GitHub's API, and what was posted to it. */
export interface GithubStandIn {
  url: string;
  posted: {
    path: string;
    body: Record<string, unknown>;
  }[];
  close: () => void;
}

/** A finished run of a preset: each node's output, what its approvals asked, and why it failed, if it did. */
export interface PresetRun {
  outputs: Record<string, string>;
  asked: string[];
  error?: string;
}
