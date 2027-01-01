import type { GitConfig } from "#lib/common/types";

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

/** The server a node works on. */
export interface Phabricator {
  /** Calls a Conduit method. */
  call: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** The web address of a task or revision, by its name. */
  url: (name: string) => string;
}
