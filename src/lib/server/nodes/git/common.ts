import type { GitConfig } from "#lib/common/types.ts";

/** The fields of a Git node after placeholders are filled in. */
export type GitRequest = Pick<GitConfig, "provider" | "action" | "draft" | "state" | "mergeMethod"> & {
  baseUrl: string;
  repo: string;
  path: string;
  ref: string;
  number: string;
  title: string;
  body: string;
  sourceBranch: string;
  targetBranch: string;
  diff: string;
  testPlan: string;
  /** Name of the secret holding the token (read from SECRET_<name>); empty for no token. */
  tokenSecret: string;
};

/** One API request: method, path below the API base URL, and an optional JSON or form body. */
export interface Call {
  method: "GET" | "POST" | "PUT" | "PATCH";
  path: string;
  body?: unknown;
  /** Sent as application/x-www-form-urlencoded instead of a JSON body. */
  form?: URLSearchParams;
  accept?: string;
}

/** Sends one call and returns the reply text; throws with a clear message if it fails. */
export type Send = (call: Call) => Promise<string>;

/** One Git node's run, as a provider gets it. */
export interface GitRun {
  request: GitRequest;
  send: Send;
  token: string;
  /** The API base URL the calls go to, without a trailing slash. */
  base: string;
}

/** What each provider (GitHub, GitLab, Phabricator) supplies to the Git node. */
export interface GitProvider {
  /** Shown in error messages. */
  name: string;
  /** Empty when the provider has no public server, so the node must give one. */
  defaultBaseUrl: string;
  /** Accept header for calls that don't set their own. */
  accept: string;
  /** Headers that carry the token. Providers that send it in the body leave this out. */
  authHeaders?: (token: string) => Record<string, string>;
  /** Runs the action with as many calls as it needs and returns the node's output. */
  run: (run: GitRun) => Promise<string>;
}

/** The actions that change something, and so need a token. */
export const WRITES = new Set<GitRequest["action"]>([
  "create-issue",
  "comment",
  "comment-pr",
  "create-pr",
  "update-pr",
  "merge-pr",
]);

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

/** Throws when an update would change nothing. */
export function needSomeChange(r: GitRequest) {
  if (!r.title.trim() && !r.body.trim() && !r.targetBranch.trim() && !r.state) {
    throw new Error("Enter at least one change: a new title, description, target branch, or close or reopen.");
  }
}

/** Removes the token from text a server sent back, such as an error that quotes it. */
export const withoutToken = (text: string, token: string) => (token ? text.split(token).join("[the token]") : text);

/** Parses a JSON reply. */
export const json = (text: string) => JSON.parse(text) as Record<string, unknown> & Record<string, unknown>[];
/** Formats output JSON. */
export const out = (value: unknown) => JSON.stringify(value, null, 2);
