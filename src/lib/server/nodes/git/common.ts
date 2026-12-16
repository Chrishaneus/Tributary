import type { GitConfig } from "#lib/shared/types.ts";

/** The fields of a Git node after placeholders are filled in. */
export type GitRequest = Pick<GitConfig, "provider" | "action"> & {
  baseUrl: string;
  repo: string;
  path: string;
  ref: string;
  number: string;
  title: string;
  body: string;
  /** Name of the secret holding the token (read from SECRET_<name>); empty for no token. */
  tokenSecret: string;
};

/** One API request: method, path below the API base URL, optional JSON body and Accept header. */
export interface Call {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  accept?: string;
}

/** What each provider (GitHub, GitLab) supplies to the Git node. */
export interface GitProvider {
  /** Shown in error messages. */
  name: string;
  defaultBaseUrl: string;
  /** Accept header for calls that don't set their own. */
  accept: string;
  authHeaders: (token: string) => Record<string, string>;
  /** The API calls an action needs. */
  calls: (r: GitRequest) => Call[];
  /** Turns the replies (one per call, in order) into the node's output. */
  shape: (r: GitRequest, replies: string[]) => string;
}

/** Returns the trimmed value, or throws asking for `what`. */
export function need(value: string, what: string): string {
  if (!value.trim()) throw new Error(`Enter ${what}.`);
  return value.trim();
}

/** Checks an issue or pull request number. */
export const issueNumber = (n: string) => {
  const value = need(n, "the issue or pull request number");
  if (!/^\d+$/.test(value)) throw new Error(`"${value}" isn't an issue or pull request number.`);
  return value;
};

/** Parses a JSON reply. */
export const json = (text: string) => JSON.parse(text) as Record<string, unknown> & Record<string, unknown>[];
/** Formats output JSON. */
export const out = (value: unknown) => JSON.stringify(value, null, 2);
